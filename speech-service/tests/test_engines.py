"""Engine selection / pivot / fallback logic with fakes. No ML libraries needed."""
import pytest

import engines
from engines import ChainTTS, IndicTrans2MT, build_mt, build_tts, parse_list


def test_parse_list():
    assert parse_list("mms, GTTS ,,") == ["mms", "gtts"]
    assert parse_list("") == []


class Ok:
    def __init__(self, tag): self.tag, self.calls = tag, 0
    def synthesize(self, text, lang):
        self.calls += 1
        return self.tag


class Bad:
    def __init__(self): self.calls = 0
    def synthesize(self, text, lang):
        self.calls += 1
        raise RuntimeError("down")


def test_chain_uses_first_working_engine_and_stops():
    a, b = Ok(b"A"), Ok(b"B")
    assert ChainTTS([a, b]).synthesize("x", "hi") == b"A" and b.calls == 0


def test_chain_falls_back_in_order():
    bad, ok = Bad(), Ok(b"B")
    assert ChainTTS([bad, ok]).synthesize("x", "hi") == b"B" and bad.calls == 1


def test_chain_raises_when_all_fail():
    with pytest.raises(RuntimeError, match="all TTS engines failed"):
        ChainTTS([Bad(), Bad()]).synthesize("x", "hi")
    with pytest.raises(ValueError):
        ChainTTS([])


def test_build_tts_skips_unavailable_engines(monkeypatch):
    class NoGtts:
        def __init__(self): raise ImportError("no gtts")
    monkeypatch.setattr(engines, "MmsTTS", lambda device: Ok(b"M"))
    monkeypatch.setattr(engines, "GttsTTS", NoGtts)
    t = build_tts("mms,gtts", "cpu")
    assert t.synthesize("x", "hi") == b"M"                 # single working engine is returned directly


def test_build_tts_chain_and_errors(monkeypatch):
    monkeypatch.setattr(engines, "MmsTTS", lambda device: Ok(b"M"))
    monkeypatch.setattr(engines, "GttsTTS", lambda: Ok(b"G"))
    assert isinstance(build_tts("mms,gtts", "cpu"), ChainTTS)
    with pytest.raises(RuntimeError, match="no TTS engine"):
        build_tts("bogus", "cpu")
    def boom(*a, **k): raise ImportError("x")
    monkeypatch.setattr(engines, "MmsTTS", boom)
    monkeypatch.setattr(engines, "GttsTTS", boom)
    with pytest.raises(RuntimeError, match="no TTS engine"):
        build_tts("mms,gtts", "cpu")


def test_build_mt_rejects_unknown_engine():
    with pytest.raises(ValueError, match="unknown MT_ENGINE"):
        build_mt("google-web", "cpu")


def _mt(monkeypatch):
    mt = IndicTrans2MT.__new__(IndicTrans2MT)   # skip the heavy __init__
    calls = []
    monkeypatch.setattr(mt, "_direct", lambda text, s, t: calls.append((s, t)) or f"<{t}:{text}>", raising=False)
    return mt, calls


def test_indictrans2_uses_direct_models_for_english(monkeypatch):
    mt, calls = _mt(monkeypatch)
    assert mt.translate("hello", "en", "hi") == "<hi:hello>" and calls == [("en", "hi")]
    mt, calls = _mt(monkeypatch)
    mt.translate("namaste", "hi", "en")
    assert calls == [("hi", "en")]


def test_indictrans2_pivots_indic_to_indic_through_english(monkeypatch):
    mt, calls = _mt(monkeypatch)
    assert mt.translate("namaste", "hi", "kn") == "<kn:<en:namaste>>"
    assert calls == [("hi", "en"), ("en", "kn")]


def test_same_language_is_returned_unchanged(monkeypatch):
    mt, calls = _mt(monkeypatch)
    assert mt.translate("hello", "kn", "kn") == "hello" and calls == []


def test_load_real_pipeline_parts_preloads_all_supported_voices(monkeypatch):
    loaded_voices = []

    class DummyTTS:
        def _load(self, lang):
            loaded_voices.append(lang)

    monkeypatch.delenv("PRELOAD_VOICES", raising=False)
    monkeypatch.setenv("MT_ENGINE", "nllb")
    monkeypatch.setattr(engines, "pick_device", lambda: "cpu")
    monkeypatch.setattr(engines, "WhisperASR", lambda device: object())
    monkeypatch.setattr(engines, "build_mt", lambda name, device: object())
    monkeypatch.setattr(engines, "build_tts", lambda spec, device: DummyTTS())

    engines.load_real_pipeline_parts()
    assert tuple(loaded_voices) == engines.SUPPORTED


def test_groq_asr_and_mt_with_mock_transport(monkeypatch):
    import httpx
    import numpy as np

    def asr_handler(request):
        assert request.url.path.endswith("/audio/transcriptions")
        assert request.headers["authorization"] == "Bearer gsk_test"
        return httpx.Response(200, json={
            "language": "english",
            "text": "Hello everyone",
            "segments": [{"text": " Hello everyone", "no_speech_prob": 0.01, "avg_logprob": -0.2}],
        })

    def mt_handler(request):
        assert request.url.path.endswith("/chat/completions")
        return httpx.Response(200, json={
            "choices": [{"message": {"content": "सभी को नमस्कार"}}]
        })

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    asr = engines.build_asr("groq", "cpu")
    asr.client = httpx.Client(
        base_url="https://api.groq.com/openai/v1",
        headers={"Authorization": "Bearer gsk_test"},
        transport=httpx.MockTransport(asr_handler),
    )
    segs, det = asr.transcribe(np.zeros(1600, dtype=np.float32), None, None)
    assert det == "en"
    assert segs[0]["text"] == " Hello everyone"

    mt = engines.build_mt("groq", "cpu")
    mt.client = httpx.Client(
        base_url="https://api.groq.com/openai/v1",
        headers={"Authorization": "Bearer gsk_test"},
        transport=httpx.MockTransport(mt_handler),
    )
    assert mt.translate("Hello everyone", "en", "hi") == "सभी को नमस्कार"
    assert mt.translate("Hello", "en", "en") == "Hello"


def test_groq_asr_drops_unsupported_hallucinated_language(monkeypatch):
    import httpx
    import numpy as np

    def asr_handler(request):
        return httpx.Response(200, json={
            "language": "icelandic",
            "text": "Það er þá fædd.",
            "segments": [{"text": " Það er þá fædd.", "no_speech_prob": 0.1, "avg_logprob": -0.3}],
        })

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    asr = engines.build_asr("groq", "cpu")
    asr.client = httpx.Client(
        base_url="https://api.groq.com/openai/v1",
        headers={"Authorization": "Bearer gsk_test"},
        transport=httpx.MockTransport(asr_handler),
    )
    segs, det = asr.transcribe(np.zeros(1600, dtype=np.float32), None, None)
    assert segs == []
    assert det is None


def test_groq_retries_once_on_stale_connection(monkeypatch):
    import httpx
    import numpy as np

    calls = {"n": 0}

    def asr_handler(request):
        calls["n"] += 1
        if calls["n"] == 1:
            raise httpx.WriteTimeout("The write operation timed out")
        return httpx.Response(200, json={
            "language": "en",
            "text": "Recovered chunk",
            "segments": [{"text": " Recovered chunk", "no_speech_prob": 0.02, "avg_logprob": -0.2}],
        })

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    asr = engines.build_asr("groq", "cpu")
    asr.client = httpx.Client(
        base_url="https://api.groq.com/openai/v1",
        headers={"Authorization": "Bearer gsk_test"},
        transport=httpx.MockTransport(asr_handler),
    )
    segs, det = asr.transcribe(np.zeros(1600, dtype=np.float32), None, None)
    assert calls["n"] == 2
    assert det == "en"
    assert segs[0]["text"] == " Recovered chunk"


def test_groq_mt_pins_working_fallback_after_404(monkeypatch):
    import httpx

    seen_models = []

    def mt_handler(request):
        import json
        payload = json.loads(request.content.decode("utf-8"))
        seen_models.append(payload["model"])
        if payload["model"] == "bad-model":
            return httpx.Response(404, json={"error": {"message": "not found"}})
        return httpx.Response(200, json={"choices": [{"message": {"content": "नमस्ते"}}]})

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    mt = engines.GroqMT(model="bad-model")
    mt.client = httpx.Client(
        base_url="https://api.groq.com/openai/v1",
        headers={"Authorization": "Bearer gsk_test"},
        transport=httpx.MockTransport(mt_handler),
    )
    assert mt.translate("Hello", "en", "hi") == "नमस्ते"
    assert mt.translate("Hi", "en", "hi") == "नमस्ते"
    assert seen_models == ["bad-model", engines.GroqMT.FALLBACK_MODEL, engines.GroqMT.FALLBACK_MODEL]


def test_groq_gpt_oss_sets_low_reasoning_effort_and_lazy_fallback(monkeypatch):
    import json
    import httpx

    seen = {}

    def mt_handler(request):
        seen["payload"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(200, json={"choices": [{"message": {"content": "नमस्ते"}}]})

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    mt = engines.build_mt("groq", "cpu")
    assert isinstance(mt, engines.FallbackMT)
    assert mt.fallback is None  # NllbMT must not load eagerly at startup
    mt.client = httpx.Client(
        base_url="https://api.groq.com/openai/v1",
        headers={"Authorization": "Bearer gsk_test"},
        transport=httpx.MockTransport(mt_handler),
    )
    assert mt.translate("Hello", "en", "hi") == "नमस्ते"
    assert seen["payload"]["model"] == "openai/gpt-oss-120b"
    assert seen["payload"]["reasoning_effort"] == "low"


def test_groq_asr_falls_back_to_local_on_429(monkeypatch):
    import httpx
    import numpy as np

    class DummyLocalASR:
        def __init__(self, device):
            self.device = device
            self.preloaded = False
            self.calls = 0

        def preload(self):
            self.preloaded = True

        def transcribe(self, samples, language, prev_text):
            self.calls += 1
            return [{"text": "Fallback transcript", "no_speech_prob": 0.01, "avg_logprob": -0.2}], "en"

    monkeypatch.setenv("GROQ_API_KEY", "gsk_test")
    monkeypatch.setattr(engines, "WhisperASR", lambda device: DummyLocalASR(device))
    asr = engines.build_asr("groq", "cuda")
    assert isinstance(asr, engines.FallbackASR)
    assert asr.fallback is None  # local Whisper must not load eagerly at startup

    asr.client = httpx.Client(
        base_url="https://api.groq.com/openai/v1",
        headers={"Authorization": "Bearer gsk_test"},
        transport=httpx.MockTransport(lambda req: httpx.Response(429, json={"error": {"message": "rate limit"}})),
    )
    segs, det = asr.transcribe(np.zeros(1600, dtype=np.float32), None, None)
    assert det == "en"
    assert segs[0]["text"] == "Fallback transcript"
    assert asr.fallback is not None and asr.fallback.preloaded and asr.fallback.calls == 1

