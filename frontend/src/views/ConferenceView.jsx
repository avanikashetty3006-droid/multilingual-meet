import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  TrackToggle,
  useRoomContext,
} from '@livekit/components-react';
import { Track, RoomEvent } from 'livekit-client';
import { Copy, Check, PhoneOff, Activity, Globe, ShieldAlert, Volume2, VolumeX } from 'lucide-react';

import { VideoGrid } from '../VideoGrid';
import { SubtitlePanel } from '../SubtitlePanel';
import { useRoomSocket } from '../useRoomSocket';
import { MicCaptureManager } from '../micWorklet';
import { AudioQueue } from '../audioQueue';
import { createStatsTracker } from '../netStats';
import { api } from '../api/client';
import { wsUrl } from '../utils/wsUrl';

// Empty by default: URLs are derived from the page address (see utils/wsUrl.js). Optional dev override only.
const CALL_SERVER_URL = import.meta.env.VITE_CALL_SERVER_URL || '';

export function ConferenceView({ session, onLeave }) {
  const [currentLang, setCurrentLang] = useState(session.lang || 'hi');
  const [mainCaptions, setMainCaptions] = useState([]);
  const [overlapCaptions, setOverlapCaptions] = useState([]);
  const [showDebug, setShowDebug] = useState(false);
  const [simulatePoor, setSimulatePoor] = useState(false);
  const [lastChunkDelayMs, setLastChunkDelayMs] = useState(null);
  const [micError, setMicError] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [muteOriginal, setMuteOriginal] = useState(true);
  const [hasTranslatedAudio, setHasTranslatedAudio] = useState(false);

  const audioQueueRef = useRef(null);
  const micManagerRef = useRef(null);
  const liveKitStatsGetterRef = useRef(null);
  const mutedRef = useRef(!session.initialMic);
  const duckedRef = useRef(false);
  const suppressOriginalRef = useRef(false);

  const applyCallAudioVolume = useCallback(() => {
    const suppress = suppressOriginalRef.current;
    const ducked = duckedRef.current;
    document.querySelectorAll('audio').forEach((el) => {
      if (el === audioQueueRef.current?.currentAudio) return;
      if (suppress) {
        el.muted = true;
        el.volume = 0;
      } else {
        el.muted = false;
        el.volume = ducked ? 0.15 : 1.0;
      }
    });
  }, []);

  // AudioQueue with ducking + MutationObserver so new LiveKit <audio> elements never leak raw voice in Audio Mode
  useEffect(() => {
    audioQueueRef.current = new AudioQueue({
      onDuckStart: () => {
        duckedRef.current = true;
        applyCallAudioVolume();
      },
      onDuckEnd: () => {
        duckedRef.current = false;
        applyCallAudioVolume();
      },
    });

    const observer = new MutationObserver(() => applyCallAudioVolume());
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      audioQueueRef.current?.clear();
    };
  }, [applyCallAudioVolume]);

  const handleTranslation = useCallback((msg) => {
    if (msg.ts_ms) {
      setLastChunkDelayMs(Math.max(0, Date.now() - msg.ts_ms));
    }

    if (msg.lane === 'overlap') {
      setOverlapCaptions((prev) => [msg, ...prev].slice(0, 15));
    } else {
      setMainCaptions((prev) => [msg, ...prev].slice(0, 50));
    }

    if (msg.audio_url && msg.mode === 'audio') {
      setHasTranslatedAudio(true);
      audioQueueRef.current?.enqueue(msg.audio_url);
    }
  }, []);

  const registerStatsGetter = useCallback((getter) => {
    liveKitStatsGetterRef.current = getter;
  }, []);

  const handleMuteChange = useCallback((isMuted) => {
    mutedRef.current = isMuted;
    micManagerRef.current?.setMuted(isMuted);
  }, []);

  const getLiveKitStats = useCallback(async () => {
    if (liveKitStatsGetterRef.current) {
      return await liveKitStatsGetterRef.current();
    }
    return null;
  }, []);

  const {
    connected: wsConnected,
    participants,
    activeSpeaker,
    mode,
    lastNetStats,
    setLanguage,
  } = useRoomSocket({
    callServerUrl: CALL_SERVER_URL,
    onMeetingEnded: () => {
      alert('The host ended this meeting.');
      handleLeaveCall();
    },
    roomId: session.roomId,
    participantId: session.participantId,
    name: session.name,
    lang: currentLang,
    onTranslation: handleTranslation,
    getLiveKitStats,
    simulatePoor,
  });

  // Start mic streaming to Call Server
  useEffect(() => {
    if (!session.roomId || !session.participantId) return;

    setMicError(null);
    const audioWsUrl = wsUrl(
      `/ws/audio/${encodeURIComponent(session.roomId)}/${encodeURIComponent(session.participantId)}`,
      CALL_SERVER_URL
    );

    const micManager = new MicCaptureManager(audioWsUrl, {
      onError: (errMsg) => {
        setMicError(errMsg);
      },
    });
    micManager.setMuted(mutedRef.current);
    micManagerRef.current = micManager;

    micManager.start().catch((err) => {
      console.warn('Microphone capture initialization failed:', err);
      setMicError('Microphone stream error. Check permissions.');
    });

    return () => {
      micManager.stop();
      micManagerRef.current = null;
    };
  }, [session.roomId, session.participantId]);

  const handleLangChange = (e) => {
    const newLang = e.target.value;
    setCurrentLang(newLang);
    setHasTranslatedAudio(false);
    setLanguage(newLang);
  };

  const handleCopyMeetingLink = () => {
    const url = `${window.location.origin}/m/${session.roomId}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleEndMeetingForAll = async () => {
    if (confirm('Are you sure you want to end this meeting for all participants?')) {
      try {
        await api.meetings.end(session.roomId);
      } catch (e) {
        console.warn('Failed to end meeting on server:', e);
      }
      handleLeaveCall();
    }
  };

  const handleLeaveCall = () => {
    micManagerRef.current?.stop();
    audioQueueRef.current?.clear();
    if (onLeave) onLeave();
  };

  const isAudioMode = mode.mode === 'audio';
  const suppressOriginalVoice = isAudioMode && muteOriginal && hasTranslatedAudio;

  useEffect(() => {
    suppressOriginalRef.current = suppressOriginalVoice;
    applyCallAudioVolume();
  }, [suppressOriginalVoice, applyCallAudioVolume]);

  return (
    <LiveKitRoom
      token={session.token}
      serverUrl={session.livekitUrl}
      connect={true}
      audio={session.initialMic}
      video={session.initialCam}
      options={{
        adaptiveStream: true,
        dynacast: true,
        videoCaptureDefaults: {
          resolution: { width: 640, height: 360, frameRate: 20 },
        },
        publishDefaults: {
          simulcast: false,
          videoEncoding: { maxBitrate: 350_000, maxFramerate: 20 },
        },
      }}
      className="conference-shell"
    >
      <LiveKitController
        onRegisterStatsGetter={registerStatsGetter}
        onMuteChange={handleMuteChange}
      />

      {micError && (
        <div style={{ backgroundColor: '#ef4444', color: '#fff', padding: '6px 12px', fontSize: '12px', textAlign: 'center', zIndex: 100 }}>
          ⚠️ {micError}
        </div>
      )}

      {/* Top Navigation Bar */}
      <header className="conf-header">
        <div className="header-left">
          <img
            src="/vaak_logo.png"
            alt="VAAK"
            style={{ height: '28px', width: 'auto', objectFit: 'contain' }}
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
          <h2 className="room-title">Room: {session.roomId}</h2>
          <span className="participant-count-badge">
            👥 {participants.length || 1} participant{participants.length !== 1 ? 's' : ''}
          </span>
          <button
            onClick={handleCopyMeetingLink}
            className="btn-outline"
            style={{ padding: '3px 8px', fontSize: '0.75rem' }}
            title="Copy meeting link"
          >
            {copiedLink ? <Check size={13} color="var(--status-online)" /> : <Copy size={13} />}
            <span>{copiedLink ? 'Copied' : 'Share Link'}</span>
          </button>
        </div>

        <div className="header-center">
          <div className={`mode-badge ${isAudioMode ? 'badge-audio' : 'badge-sub'}`}>
            <span className="mode-dot"></span>
            <span className="mode-text">
              {isAudioMode ? 'Audio Mode' : 'Subtitle Mode (Adaptive)'}
            </span>
            <span className="mode-reason">({mode.reason || 'monitoring'})</span>
          </div>
        </div>

        <div className="header-right">
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', color: 'var(--vaak-muted-lilac)' }}>
            <Globe size={14} />
            <span>Listening:</span>
            <select
              value={currentLang}
              onChange={handleLangChange}
              className="select-custom"
              style={{
                padding: '4px 10px',
                fontSize: '0.8rem',
                backgroundColor: '#211526',
                color: '#e8e2e8',
                border: '1px solid rgba(162, 143, 165, 0.35)',
              }}
            >
              <option value="en">English</option>
              <option value="hi">Hindi (हिंदी)</option>
              <option value="kn">Kannada (ಕನ್ನಡ)</option>
              <option value="ta">Tamil (தமிழ்)</option>
              <option value="te">Telugu (తెలుగు)</option>
              <option value="ml">Malayalam (മലയാളം)</option>
              <option value="mr">Marathi (मराठी)</option>
            </select>
          </label>

          {isAudioMode && hasTranslatedAudio && (
            <button
              onClick={() => setMuteOriginal((v) => !v)}
              className="btn-outline"
              style={{ padding: '4px 10px', fontSize: '0.78rem' }}
              title="Mute speaker's original voice while listening to translated audio"
            >
              {muteOriginal ? <VolumeX size={13} /> : <Volume2 size={13} />}
              <span>{muteOriginal ? 'Original: Muted' : 'Original: On'}</span>
            </button>
          )}

          <button
            onClick={() => setShowDebug(!showDebug)}
            className="btn-outline"
            style={{ padding: '4px 10px', fontSize: '0.78rem' }}
          >
            <Activity size={13} />
            <span>{showDebug ? 'Hide QoS' : 'QoS Stats'}</span>
          </button>
        </div>
      </header>

      {/* Main Conference Content */}
      <div className="conf-body">
        <main className="conf-stage">
          <VideoGrid
            activeSpeaker={activeSpeaker}
            participantsList={participants}
          />

          {showDebug && (
            <div className="debug-card">
              <h4 style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '8px', color: 'var(--vaak-warm-white)' }}>
                Real-Time QoS Network Diagnostics
              </h4>

              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', marginBottom: '8px', cursor: 'pointer', color: 'var(--vaak-muted-lilac)' }}>
                <input
                  type="checkbox"
                  checked={simulatePoor}
                  onChange={(e) => setSimulatePoor(e.target.checked)}
                />
                Simulate poor network (forces Subtitle Mode in ~6s)
              </label>

              {lastNetStats ? (
                <div className="debug-grid">
                  <div>RTT: <strong>{lastNetStats.rtt_ms} ms</strong></div>
                  <div>Loss: <strong>{lastNetStats.packet_loss_pct}%</strong></div>
                  <div>Bitrate: <strong>{lastNetStats.bitrate_kbps} kbps</strong></div>
                  <div>Jitter: <strong>{lastNetStats.jitter_ms} ms</strong></div>
                  <div>Mode: <strong style={{ textTransform: 'uppercase' }}>{mode.mode}</strong></div>
                  <div>Chunk Delay: <strong>{lastChunkDelayMs !== null ? `${lastChunkDelayMs} ms` : 'Measuring...'}</strong></div>
                  {lastNetStats.simulated && <div style={{ color: '#f59e0b', gridColumn: 'span 2' }}>⚠ simulated values</div>}
                </div>
              ) : (
                <p style={{ fontSize: '11px', opacity: 0.8, color: 'var(--vaak-muted-lilac)' }}>
                  Waiting for WebRTC statistics…
                </p>
              )}
            </div>
          )}
        </main>

        <aside className="conf-sidebar">
          <SubtitlePanel
            mainCaptions={mainCaptions}
            overlapCaptions={overlapCaptions}
            participants={participants}
            currentLang={currentLang}
          />
        </aside>
      </div>

      {/* Footer Controls */}
      <footer className="conf-footer">
        <div className="controls-group">
          <TrackToggle source={Track.Source.Microphone} className="control-btn" />
          <TrackToggle source={Track.Source.Camera} className="control-btn" />

          {session.isHost && (
            <button
              onClick={handleEndMeetingForAll}
              className="control-btn btn-leave"
              style={{ backgroundColor: 'rgba(239, 68, 68, 0.3)' }}
              title="End meeting for all participants"
            >
              <ShieldAlert size={16} />
              <span>End for All</span>
            </button>
          )}

          <button onClick={handleLeaveCall} className="control-btn btn-leave">
            <PhoneOff size={16} />
            <span>Leave Meeting</span>
          </button>
        </div>
      </footer>

      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}

function findStatsSources(room) {
  const engine = room?.engine;
  const pcm = engine?.pcManager;
  const candidates = [
    pcm?.publisher ?? engine?.publisher,
    pcm?.subscriber ?? engine?.subscriber,
  ];

  return candidates.map((t) => {
    if (!t) return null;
    const pc = t.pc ?? t._pc;
    if (pc && typeof pc.getStats === 'function') return pc;
    if (typeof t.getStats === 'function') return t;
    return null;
  });
}

function LiveKitController({ onRegisterStatsGetter, onMuteChange }) {
  const room = useRoomContext();

  useEffect(() => {
    if (!room) return;

    const tracker = createStatsTracker();
    let warned = false;

    const getStats = async () => {
      const sources = findStatsSources(room);
      if (!sources[0] && !sources[1]) {
        if (!warned) {
          warned = true;
          console.warn('[VAAK] No RTCPeerConnection found on room.engine.');
        }
        return null;
      }
      const reports = await Promise.all(
        sources.map((s) => (s ? s.getStats().catch(() => null) : Promise.resolve(null)))
      );
      return tracker(reports);
    };

    onRegisterStatsGetter(getStats);

    const checkMuteState = () => {
      const isMuted = !room.localParticipant.isMicrophoneEnabled;
      onMuteChange(isMuted);
    };

    room.on(RoomEvent.TrackMuted, checkMuteState);
    room.on(RoomEvent.TrackUnmuted, checkMuteState);
    room.on(RoomEvent.LocalTrackPublished, checkMuteState);
    room.on(RoomEvent.LocalTrackUnpublished, checkMuteState);

    checkMuteState();

    return () => {
      room.off(RoomEvent.TrackMuted, checkMuteState);
      room.off(RoomEvent.TrackUnmuted, checkMuteState);
      room.off(RoomEvent.LocalTrackPublished, checkMuteState);
      room.off(RoomEvent.LocalTrackUnpublished, checkMuteState);
    };
  }, [room, onRegisterStatsGetter, onMuteChange]);

  return null;
}
