"""Real ML engines (MOCK=0). Heavy libraries are imported lazily so MOCK=1 and the unit tests need none of them.

Choose engines with environment variables (all CPU friendly, Windows friendly):
  ASR  ASR_ENGINE=whisper (default) | groq
         whisper     : faster-whisper (CTranslate2, int8) WHISPER_MODEL=tiny|base|small
         groq        : Groq Whisper API (whisper-large-v3-turbo, requires GROQ_API_KEY)
  MT   MT_ENGINE=indictrans2 (default) | nllb | groq
         indictrans2 : AI4Bharat IndicTrans2 distilled 200M, English pivot for Indic<->Indic. Needs a Hugging Face
                       login (gated models): `huggingface-cli login` and accept the terms on both model pages.
         nllb        : NLLB-200 distilled 600M via CTranslate2 int8 (no login; convert once, NLLB_CT2_DIR)
         groq        : Groq LLM translation (llama-3.3-70b-versatile, requires GROQ_API_KEY)
  TTS  TTS_ENGINE=mms,gtts (default) : engines are tried in this order per sentence
         mms  : facebook/mms-tts-<lang> (offline, WAV)
         gtts : Google gTTS (needs internet; MP3 is converted to WAV with miniaudio)
There is NO silent fallback to canned sentences or web translators: if a model cannot load, /v1/health shows the
reason and chunks get HTTP 503.
"""
import io
import logging
import os
import shutil
import sys
import threading
from pathlib import Path
from typing import List, Optional, Tuple

import numpy as np

from audio_io import encode_wav
from langs import MMS, NLLB, SUPPORTED, WHISPER

log = logging.getLogger("speech-engines")

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small")
NLLB_TOKENIZER = os.getenv("NLLB_TOKENIZER", "facebook/nllb-200-distilled-600M")
NLLB_CT2_DIR = os.getenv("NLLB_CT2_DIR", str(Path(__file__).parent / "models" / "nllb-600m-ct2"))
MT_BEAM = int(os.getenv("MT_BEAM", "2"))
THREADS = int(os.getenv("CPU_THREADS", "0")) or min(4, os.cpu_count() or 2)


def _register_cuda_dll_dirs() -> None:
    """Expose NVIDIA CUDA/cuDNN DLL folders on Windows when provided via env or site-packages."""
    candidates = []
    for raw in os.getenv("CUDA_DLL_DIRS", "").split(";"):
        raw = raw.strip()
        if raw:
            candidates.append(Path(raw))
    nv_root = Path(sys.prefix) / "Lib" / "site-packages" / "nvidia"
    if nv_root.is_dir():
        candidates.extend(nv_root.glob("*/bin"))
    for d in candidates:
        if d.is_dir():
            if hasattr(os, "add_dll_directory"):
                try:
                    os.add_dll_directory(str(d))
                except OSError:
                    pass
            os.environ["PATH"] = f"{d};{os.environ.get('PATH', '')}"


def _torch_cuda_available() -> bool:
    try:
        import torch  # type: ignore
        return bool(torch.cuda.is_available())
    except Exception:
        return False


def pick_device() -> str:
    _register_cuda_dll_dirs()
    forced = os.getenv("CT2_DEVICE", "").strip().lower()
    if forced in ("cpu", "cuda"):
        return forced
    if _torch_cuda_available():
        return "cuda"
    return "cpu"


class WhisperASR:
    def __init__(self, model_name: str = WHISPER_MODEL, device: str = "cpu"):
        from faster_whisper import WhisperModel  # type: ignore
        compute = "int8" if device == "cpu" else os.getenv("WHISPER_CUDA_COMPUTE", "int8_float16")
        self.beam_size = int(os.getenv("ASR_BEAM", "1"))
        log.info("loading faster-whisper %s on %s (%s, threads=%d, beam=%d)", model_name, device, compute, THREADS, self.beam_size)
        try:
            self.model = WhisperModel(model_name, device=device, compute_type=compute, cpu_threads=THREADS, local_files_only=True)
        except Exception:
            self.model = WhisperModel(model_name, device=device, compute_type=compute, cpu_threads=THREADS)

    def preload(self) -> None:
        """Run a short silent buffer at startup to warm CTranslate2/Whisper JIT."""
        self.transcribe(np.zeros(8000, dtype=np.float32), "en", None)

    def transcribe(self, samples: np.ndarray, language: Optional[str], prev_text: Optional[str]) -> Tuple[List[dict], Optional[str]]:
        segs, info = self.model.transcribe(
            samples,
            language=WHISPER.get(language) if language else None,
            beam_size=self.beam_size,
            vad_filter=False,                      # the call server already cut the speech
            without_timestamps=True,               # skip timestamp tokens for lower CPU latency
            initial_prompt=prev_text or None,
            condition_on_previous_text=False,
        )
        out = [{"text": s.text, "no_speech_prob": s.no_speech_prob, "avg_logprob": s.avg_logprob} for s in segs]
        raw_lang = (getattr(info, "language", None) or "").strip().lower()
        detected = raw_lang if raw_lang in WHISPER else None
        if language is None and raw_lang and detected is None:
            log.info("dropped unsupported auto-detected language %r (likely noise hallucination)", raw_lang)
            return [], None
        return out, detected


class NllbMT:
    @staticmethod
    def ensure_converted(ct2_dir: str = NLLB_CT2_DIR, tokenizer_name: str = NLLB_TOKENIZER) -> None:
        target = Path(ct2_dir)
        if target.exists() and (target / "model.bin").is_file():
            return
        import ctranslate2  # type: ignore
        tmp = target.with_name(target.name + ".tmp")
        if tmp.exists():
            shutil.rmtree(tmp, ignore_errors=True)
        target.parent.mkdir(parents=True, exist_ok=True)
        log.info("converting %s -> %s (one-time int8 CT2 setup)", tokenizer_name, target)
        converter = ctranslate2.converters.TransformersConverter(tokenizer_name)
        converter.convert(str(tmp), quantization="int8", force=True)
        if target.exists():
            shutil.rmtree(target, ignore_errors=True)
        tmp.rename(target)

    def __init__(self, ct2_dir: str = NLLB_CT2_DIR, tokenizer_name: str = NLLB_TOKENIZER, device: str = "cpu"):
        import ctranslate2  # type: ignore
        from transformers import AutoTokenizer  # type: ignore
        if not Path(ct2_dir).exists():
            if os.getenv("NLLB_AUTO_CONVERT", "0") == "1":
                self.ensure_converted(ct2_dir, tokenizer_name)
            else:
                raise FileNotFoundError(
                    f"NLLB model folder not found: {ct2_dir}. Convert it once with scripts/convert_nllb.ps1 "
                    "(see README) or set NLLB_CT2_DIR / NLLB_AUTO_CONVERT=1.")
        compute = "int8_float16" if device == "cuda" else "int8"
        log.info("loading NLLB CT2 model from %s on %s (%s, threads=%d, beam=%d)", ct2_dir, device, compute, THREADS, MT_BEAM)
        self.translator = ctranslate2.Translator(ct2_dir, device=device, compute_type=compute,
                                                 inter_threads=1, intra_threads=THREADS)
        self.tokenizer_name = tokenizer_name
        self._tok = {}
        self._tok_lock = threading.Lock()
        self._AutoTokenizer = AutoTokenizer

    def _tokenizer(self, src_code: str):
        with self._tok_lock:
            if src_code not in self._tok:
                try:
                    self._tok[src_code] = self._AutoTokenizer.from_pretrained(self.tokenizer_name, src_lang=src_code, local_files_only=True)
                except Exception:
                    self._tok[src_code] = self._AutoTokenizer.from_pretrained(self.tokenizer_name, src_lang=src_code)
            return self._tok[src_code]

    def preload(self, langs: Tuple[str, ...] = ("en", "hi", "kn")) -> None:
        """Load tokenizers and run a 1-word warmup so the first live chunk does not stall >12s."""
        for lang in langs:
            if lang in NLLB:
                self._tokenizer(NLLB[lang])
        try:
            self.translate("Hello", "en", "hi")
        except Exception as e:
            log.warning("NLLB warmup skipped: %s", e)

    def translate(self, text: str, src: str, tgt: str) -> str:
        if src not in NLLB or tgt not in NLLB:
            raise ValueError(f"unsupported language pair {src}->{tgt}")
        tok = self._tokenizer(NLLB[src])
        tokens = tok.convert_ids_to_tokens(tok.encode(text))
        res = self.translator.translate_batch([tokens], target_prefix=[[NLLB[tgt]]], beam_size=MT_BEAM,
                                              max_decoding_length=256)
        out = res[0].hypotheses[0][1:]  # first token is the target language tag
        return tok.decode(tok.convert_tokens_to_ids(out), skip_special_tokens=True).strip()


class MmsTTS:
    """facebook/mms-tts-<lang>: one small VITS model per language, loaded on first use and cached."""

    def __init__(self, device: str = "cpu"):
        import torch  # type: ignore
        from transformers import AutoTokenizer, VitsModel  # type: ignore
        if device == "cpu":
            torch.set_num_threads(THREADS)
        self.torch, self.AutoTokenizer, self.VitsModel, self.device = torch, AutoTokenizer, VitsModel, device
        self._models = {}
        self._lock = threading.Lock()

    def _load(self, lang: str):
        with self._lock:
            if lang not in self._models:
                if lang not in MMS:
                    raise ValueError(f"no TTS voice for {lang}")
                name = f"facebook/mms-tts-{MMS[lang]}"
                log.info("loading TTS voice %s", name)
                self._models[lang] = (self.VitsModel.from_pretrained(name).to(self.device).eval(),
                                      self.AutoTokenizer.from_pretrained(name))
            return self._models[lang]

    def synthesize(self, text: str, lang: str) -> bytes:
        model, tok = self._load(lang)
        inputs = tok(text, return_tensors="pt").to(self.device)
        with self.torch.no_grad():
            wave = model(**inputs).waveform[0].cpu().numpy().astype(np.float32)
        return encode_wav(wave, int(model.config.sampling_rate))


class IndicTrans2MT:
    """AI4Bharat IndicTrans2 distilled 200M. en->indic and indic->en models; Indic->Indic pivots through English."""

    EN_INDIC = "ai4bharat/indictrans2-en-indic-dist-200M"
    INDIC_EN = "ai4bharat/indictrans2-indic-en-dist-200M"
    BEAMS = MT_BEAM

    def __init__(self, device: str = "cpu"):
        import torch  # type: ignore
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer  # type: ignore
        try:
            from IndicTransToolkit.processor import IndicProcessor  # type: ignore
        except ImportError:
            from IndicTransToolkit import IndicProcessor  # type: ignore
        self.torch, self.device = torch, device
        self.AutoModel, self.AutoTok = AutoModelForSeq2SeqLM, AutoTokenizer
        self.ip = IndicProcessor(inference=True)
        self._models = {}

    def _load(self, name: str):
        if name not in self._models:
            log.info("loading %s (first use downloads about 800 MB)", name)
            tok = self.AutoTok.from_pretrained(name, trust_remote_code=True)
            dtype = self.torch.float16 if self.device == "cuda" else self.torch.float32
            model = self.AutoModel.from_pretrained(name, trust_remote_code=True, torch_dtype=dtype).to(self.device).eval()
            if self.device == "cpu" and os.getenv("MT_QUANTIZE", "1") == "1":
                model = self.torch.quantization.quantize_dynamic(
                    model, {self.torch.nn.Linear}, dtype=self.torch.qint8
                )
            self._models[name] = (model, tok)
        return self._models[name]

    def preload(self):
        self._load(self.EN_INDIC)

    def _direct(self, text: str, src: str, tgt: str) -> str:
        if src not in NLLB or tgt not in NLLB:  # IndicTrans2 uses the same FLORES codes as NLLB
            raise ValueError(f"unsupported language pair {src}->{tgt}")
        model, tok = self._load(self.EN_INDIC if src == "en" else self.INDIC_EN)
        batch = self.ip.preprocess_batch([text], src_lang=NLLB[src], tgt_lang=NLLB[tgt])
        inputs = tok(batch, truncation=True, padding="longest", return_tensors="pt", return_attention_mask=True).to(self.device)
        with self.torch.no_grad():
            out = model.generate(**inputs, use_cache=True, min_length=0, max_length=256,
                                 num_beams=self.BEAMS, num_return_sequences=1)
        decoded = tok.batch_decode(out, skip_special_tokens=True, clean_up_tokenization_spaces=True)
        return self.ip.postprocess_batch(decoded, lang=NLLB[tgt])[0].strip()

    def translate(self, text: str, src: str, tgt: str) -> str:
        if src == tgt:
            return text
        if src != "en" and tgt != "en":          # Indic -> English -> Indic
            return self._direct(self._direct(text, src, "en"), "en", tgt)
        return self._direct(text, src, tgt)


class GttsTTS:
    """Google gTTS (internet needed). gTTS returns MP3; it is decoded to a 16-bit mono WAV so the file matches contract A6."""

    def __init__(self):
        import gtts  # type: ignore  # noqa: F401
        import miniaudio  # type: ignore  # noqa: F401

    def synthesize(self, text: str, lang: str) -> bytes:
        import miniaudio  # type: ignore
        from gtts import gTTS  # type: ignore
        if lang not in MMS:
            raise ValueError(f"no voice for {lang}")
        buf = io.BytesIO()
        gTTS(text=text, lang=lang, slow=False).write_to_fp(buf)
        dec = miniaudio.decode(buf.getvalue(), output_format=miniaudio.SampleFormat.SIGNED16,
                               nchannels=1, sample_rate=16000)
        samples = np.array(dec.samples, dtype=np.int16).astype(np.float32) / 32768.0
        return encode_wav(samples, 16000)


class ChainTTS:
    """Try several TTS engines in order for each sentence; raise only if all of them fail."""

    def __init__(self, engines: List):
        if not engines:
            raise ValueError("ChainTTS needs at least one engine")
        self.engines = engines

    def synthesize(self, text: str, lang: str) -> bytes:
        last = None
        for e in self.engines:
            try:
                return e.synthesize(text, lang)
            except Exception as ex:  # noqa: BLE001
                last = ex
                log.warning("%s failed for %s: %s", type(e).__name__, lang, ex)
        raise RuntimeError(f"all TTS engines failed: {last}")

    def _load(self, lang: str):   # lets load_real_pipeline_parts warm the offline voices
        for e in self.engines:
            if hasattr(e, "_load"):
                e._load(lang)
                return


def parse_list(value: str) -> List[str]:
    return [x.strip().lower() for x in (value or "").split(",") if x.strip()]


def build_tts(spec: str, device: str):
    """spec like 'mms,gtts'. An engine that cannot be created is skipped with a warning; at least one must work."""
    built, errors = [], []
    for name in parse_list(spec):
        try:
            if name == "mms":
                built.append(MmsTTS(device=device))
            elif name == "gtts":
                built.append(GttsTTS())
            else:
                raise ValueError(f"unknown TTS engine '{name}' (use mms or gtts)")
        except Exception as e:  # noqa: BLE001
            errors.append(f"{name}: {e}")
            log.warning("TTS engine %s unavailable: %s", name, e)
    if not built:
        raise RuntimeError("no TTS engine could be created: " + "; ".join(errors))
    return built[0] if len(built) == 1 else ChainTTS(built)


_GROQ_LANG_NAMES = {
    "english": "en",
    "hindi": "hi",
    "kannada": "kn",
    "tamil": "ta",
    "telugu": "te",
    "malayalam": "ml",
    "marathi": "mr",
}
_LANG_LABELS = {
    "en": "English",
    "hi": "Hindi",
    "kn": "Kannada",
    "ta": "Tamil",
    "te": "Telugu",
    "ml": "Malayalam",
    "mr": "Marathi",
}


def _make_groq_client(key: str):
    import httpx  # type: ignore

    return httpx.Client(
        base_url="https://api.groq.com/openai/v1",
        headers={"Authorization": f"Bearer {key}"},
        timeout=10.0,
        limits=httpx.Limits(max_keepalive_connections=6, keepalive_expiry=15.0),
    )


def _post_with_retry(client, path: str, **kwargs):
    import httpx  # type: ignore

    for attempt in range(2):
        try:
            return client.post(path, **kwargs)
        except (httpx.RemoteProtocolError, httpx.ConnectError, httpx.WriteTimeout, httpx.ConnectTimeout):
            if attempt == 1:
                raise


class GroqASR:
    """Fast cloud ASR via Groq Whisper API (`whisper-large-v3-turbo`)."""

    def __init__(self, api_key: Optional[str] = None, model: Optional[str] = None):
        key = (api_key if api_key is not None else os.getenv("GROQ_API_KEY", "")).strip()
        if not key:
            raise RuntimeError("GROQ_API_KEY is not set for ASR_ENGINE=groq")
        self.model = (model or os.getenv("GROQ_ASR_MODEL", "whisper-large-v3-turbo")).strip()
        self.client = _make_groq_client(key)

    def preload(self) -> None:
        """Warm TCP/TLS connection to api.groq.com so the first live chunk does not hit cold handshake delay."""
        try:
            self.client.get("/models")
        except Exception as e:
            log.warning("Groq TLS warmup skipped: %s", e)

    def transcribe(self, samples: np.ndarray, language: Optional[str], prev_text: Optional[str]) -> Tuple[List[dict], Optional[str]]:
        wav_bytes = encode_wav(samples, 16000)
        data = {"model": self.model, "response_format": "verbose_json"}
        if language and language in WHISPER:
            data["language"] = WHISPER[language]
        if prev_text:
            data["prompt"] = prev_text

        res = _post_with_retry(
            self.client,
            "/audio/transcriptions",
            data=data,
            files={"file": ("chunk.wav", wav_bytes, "audio/wav")},
        )
        res.raise_for_status()
        body = res.json()

        raw_lang = (body.get("language") or "").strip().lower()
        detected = raw_lang if raw_lang in WHISPER else _GROQ_LANG_NAMES.get(raw_lang)
        if language is None and raw_lang and detected is None:
            log.info("dropped unsupported auto-detected language %r (likely noise hallucination)", raw_lang)
            return [], None

        segs = body.get("segments") or []
        out = [
            {
                "text": s.get("text", ""),
                "no_speech_prob": float(s.get("no_speech_prob", 0.0)),
                "avg_logprob": float(s.get("avg_logprob", -0.2)),
            }
            for s in segs
        ]
        if not out and (body.get("text") or "").strip():
            out = [{"text": body["text"], "no_speech_prob": 0.0, "avg_logprob": -0.2}]
        return out, detected


class GroqMT:
    """Fast cloud MT via Groq chat completions (openai/gpt-oss-120b with gpt-oss-20b fallback)."""

    DEFAULT_MODEL = "openai/gpt-oss-120b"
    FALLBACK_MODEL = "openai/gpt-oss-20b"

    def __init__(self, api_key: Optional[str] = None, model: Optional[str] = None):
        key = (api_key if api_key is not None else os.getenv("GROQ_API_KEY", "")).strip()
        if not key:
            raise RuntimeError("GROQ_API_KEY is not set for MT_ENGINE=groq")
        self.model = (model or os.getenv("GROQ_MT_MODEL", self.DEFAULT_MODEL)).strip()
        self.client = _make_groq_client(key)

    def translate(self, text: str, src: str, tgt: str) -> str:
        if src == tgt or not text.strip():
            return text
        if tgt not in _LANG_LABELS:
            raise ValueError(f"unsupported target language {tgt}")
        src_name = _LANG_LABELS.get(src, src)
        tgt_name = _LANG_LABELS[tgt]
        models_to_try = [self.model]
        if self.model != self.FALLBACK_MODEL:
            models_to_try.append(self.FALLBACK_MODEL)

        last_err: Optional[Exception] = None
        for model_id in models_to_try:
            payload = {
                "model": model_id,
                "temperature": 0,
                "max_tokens": 200,
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            f"Translate conversational speech from {src_name} to natural, fluent {tgt_name} "
                            f"using native {tgt_name} script. Output only the translation."
                        ),
                    },
                    {"role": "user", "content": text},
                ],
            }
            if "gpt-oss" in model_id:
                # Avoid multi-second hidden reasoning chains on real-time translation chunks
                payload["reasoning_effort"] = "low"
            res = _post_with_retry(self.client, "/chat/completions", json=payload)
            if res.status_code in (400, 404):
                last_err = RuntimeError(f"Groq model {model_id} returned {res.status_code}: {res.text[:200]}")
                continue
            res.raise_for_status()
            body = res.json()
            out = (body["choices"][0]["message"].get("content") or "").strip()
            if out:
                if model_id != self.model:
                    self.model = model_id
                return out
            last_err = RuntimeError(f"Groq model {model_id} returned empty translation")
        raise last_err or RuntimeError("Groq translation failed")


class FallbackASR:
    """Uses primary ASR (Groq Whisper) and falls back lazily to local WhisperASR on 429/network error."""

    def __init__(self, primary, fallback=None, fallback_factory=None):
        self.primary = primary
        self.fallback = fallback
        self._fallback_factory = fallback_factory
        self._lock = threading.Lock()

    @property
    def client(self):
        return getattr(self.primary, "client", None)

    @client.setter
    def client(self, value):
        self.primary.client = value

    @property
    def model(self):
        return getattr(self.primary, "model", None)

    def preload(self) -> None:
        if hasattr(self.primary, "preload"):
            self.primary.preload()

    def transcribe(self, samples: np.ndarray, language: Optional[str], prev_text: Optional[str]) -> Tuple[List[dict], Optional[str]]:
        try:
            return self.primary.transcribe(samples, language, prev_text)
        except Exception as e:  # noqa: BLE001
            with self._lock:
                if self.fallback is None and self._fallback_factory is not None:
                    self.fallback = self._fallback_factory()
                    if hasattr(self.fallback, "preload"):
                        self.fallback.preload()
            if self.fallback is None:
                raise
            log.warning("Primary ASR failed (%s); falling back to local ASR", e)
            return self.fallback.transcribe(samples, language, prev_text)


def build_asr(name: str, device: str):
    name = (name or "whisper").strip().lower()
    if name in ("whisper", "local"):
        return WhisperASR(device=device)
    if name == "groq":
        return FallbackASR(GroqASR(), fallback_factory=lambda: WhisperASR(device=device))
    raise ValueError(f"unknown ASR_ENGINE '{name}' (use whisper or groq)")


class FallbackMT:
    """Uses primary MT (Groq API) and falls back lazily to local MT on error."""

    def __init__(self, primary, fallback=None, fallback_factory=None):
        self.primary = primary
        self.fallback = fallback
        self._fallback_factory = fallback_factory
        self._lock = threading.Lock()

    @property
    def client(self):
        return getattr(self.primary, "client", None)

    @client.setter
    def client(self, value):
        self.primary.client = value

    def translate(self, text: str, src: str, tgt: str) -> str:
        try:
            return self.primary.translate(text, src, tgt)
        except Exception as e:
            with self._lock:
                if self.fallback is None and self._fallback_factory is not None:
                    self.fallback = self._fallback_factory()
            if self.fallback is None:
                raise
            log.warning("Primary MT failed (%s); falling back to local MT", e)
            return self.fallback.translate(text, src, tgt)


def build_mt(name: str, device: str):
    name = (name or "groq").strip().lower()
    if name == "indictrans2":
        t_dev = "cuda" if _torch_cuda_available() else "cpu"
        return IndicTrans2MT(device=t_dev)
    if name == "nllb":
        return NllbMT(device=device)
    if name == "groq":
        primary = GroqMT()
        return FallbackMT(primary, fallback_factory=lambda: NllbMT(device=device))
    raise ValueError(f"unknown MT_ENGINE '{name}' (use indictrans2, nllb, or groq)")


def load_real_pipeline_parts(preload_voices=SUPPORTED):
    """Load all three engines. Raises if something is missing (main.py reports that instead of crashing)."""
    raw_preload = os.getenv("PRELOAD_VOICES", "")
    if raw_preload.strip().lower() == "none":
        voices: Tuple[str, ...] = ()
    else:
        env_preload = parse_list(raw_preload)
        voices = tuple(env_preload) if env_preload else tuple(preload_voices)
    device = pick_device()
    torch_device = "cuda" if _torch_cuda_available() else "cpu"
    asr_name = os.getenv("ASR_ENGINE", "whisper").strip().lower()
    asr = WhisperASR(device=device) if asr_name in ("", "whisper", "local") else build_asr(asr_name, device)
    if hasattr(asr, "preload"):
        asr.preload()
    mt = build_mt(os.getenv("MT_ENGINE", "groq"), device)
    if hasattr(mt, "preload"):
        mt.preload()
    tts = build_tts(os.getenv("TTS_ENGINE", "mms,gtts"), torch_device)
    for lang in voices:   # preload all supported voices so no listener stalls on first speech
        try:
            tts._load(lang)
        except Exception as e:
            log.warning("could not preload TTS voice %s: %s", lang, e)
    return asr, mt, tts, device
