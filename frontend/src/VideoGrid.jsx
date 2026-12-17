import React, { useState } from 'react';
import {
  VideoTrack,
  useTracks,
  useParticipants,
  isTrackReference,
} from '@livekit/components-react';
import { Track } from 'livekit-client';

/**
 * Landscape Multi-User Video Grid (20+ Participant Scale):
 * - Equal side-by-side landscape divisions:
 *   1 user -> 1x1 | 2 users -> 2x1 | 3-4 users -> 2x2 | 5-6 users -> 3x2
 * - Paginated (6 per page) so 20+ participants never stack vertically or choke rendering.
 * - Highlights activeSpeaker.holder and overlap directly on each participant's tile.
 */
export function VideoGrid({ activeSpeaker, participantsList = [] }) {
  const [page, setPage] = useState(0);
  const [showRoster, setShowRoster] = useState(false);
  const TILES_PER_PAGE = 6;

  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false }
  );

  // Order screen shares first, then active holder, then others, keeping a stable grid
  const holderId = activeSpeaker?.holder;
  const sortedTracks = [...tracks].sort((a, b) => {
    if (a.source === Track.Source.ScreenShare && b.source !== Track.Source.ScreenShare) return -1;
    if (b.source === Track.Source.ScreenShare && a.source !== Track.Source.ScreenShare) return 1;
    if (a.participant.identity === holderId && b.participant.identity !== holderId) return -1;
    if (b.participant.identity === holderId && a.participant.identity !== holderId) return 1;
    if (a.participant.isLocal !== b.participant.isLocal) return a.participant.isLocal ? 1 : -1;
    return 0;
  });

  const totalPages = Math.max(1, Math.ceil(sortedTracks.length / TILES_PER_PAGE));
  // People leave: clamp page so the grid is never blank.
  const safePage = Math.min(page, totalPages - 1);
  const visibleTracks = sortedTracks.slice(
    safePage * TILES_PER_PAGE,
    (safePage + 1) * TILES_PER_PAGE
  );

  const count = visibleTracks.length;
  const gridClass =
    count <= 1 ? 'grid-1' : count === 2 ? 'grid-2' : count <= 4 ? 'grid-4' : 'grid-6';

  return (
    <div className="video-grid-container" style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '8px' }}>
      {/* Top action row */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 4px', flexShrink: 0 }}>
        <button
          type="button"
          onClick={() => setShowRoster(!showRoster)}
          style={{
            background: showRoster ? '#d3a376' : 'rgba(33, 21, 38, 0.85)',
            color: showRoster ? '#171019' : '#e8e2e8',
            border: '1px solid rgba(162, 143, 165, 0.25)',
            borderRadius: '8px',
            padding: '5px 11px',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          👥 Participants ({participantsList.length || tracks.length}) {showRoster ? '▲' : '▼'}
        </button>
      </div>

      {/* Participant Roster Drawer */}
      {showRoster && (
        <div style={{
          flexShrink: 0,
          backgroundColor: '#171019',
          border: '1px solid rgba(162, 143, 165, 0.25)',
          borderRadius: '10px',
          padding: '8px 12px',
          maxHeight: '140px',
          overflowY: 'auto',
          fontSize: '12px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
          gap: '6px',
          zIndex: 10
        }}>
          {(participantsList.length > 0 ? participantsList : tracks.map(t => ({
            participant_id: t.participant.identity,
            name: t.participant.name || t.participant.identity,
            lang: 'en'
          }))).map((p) => {
            const isH = activeSpeaker?.holder === p.participant_id;
            const isO = activeSpeaker?.overlap?.includes(p.participant_id);
            return (
              <div
                key={p.participant_id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '4px 8px',
                  borderRadius: '4px',
                  backgroundColor: isH ? 'rgba(211, 163, 118, 0.2)' : '#272c38',
                  border: isH ? '1px solid #D3A376' : '1px solid transparent',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                  <span style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: isH ? '#10b981' : isO ? '#f59e0b' : '#6b7280'
                  }} />
                  <span style={{ fontWeight: 600, color: '#f3f4f6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.name}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ fontSize: '10px', textTransform: 'uppercase', padding: '1px 5px', borderRadius: '4px', backgroundColor: '#374151', color: '#D3A376' }}>
                    {p.lang || 'EN'}
                  </span>
                  {isH && <span style={{ fontSize: '10px', color: '#10b981', fontWeight: 700 }}>🎤 Holder</span>}
                  {isO && <span style={{ fontSize: '10px', color: '#f59e0b', fontWeight: 700 }}>💬 Overlap</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Divided Landscape Video Grid */}
      {count > 0 ? (
        <div className={`video-stage-grid ${gridClass}`}>
          {visibleTracks.map((trackRef) => (
            <SingleVideoTile
              key={`${trackRef.participant.identity}-${trackRef.source}`}
              trackRef={trackRef}
              isHolder={activeSpeaker?.holder === trackRef.participant.identity}
              isOverlap={activeSpeaker?.overlap?.includes(trackRef.participant.identity)}
              isCompact={count >= 5}
            />
          ))}
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '14px', border: '1px solid rgba(162, 143, 165, 0.22)', color: '#a28fa5', backgroundColor: '#100b10' }}>
          <span>Waiting for video tracks...</span>
        </div>
      )}

      {/* Pagination Bar (only when >6 tracks) */}
      {totalPages > 1 && (
        <div className="video-pagination">
          <button
            type="button"
            onClick={() => setPage(Math.max(0, safePage - 1))}
            disabled={safePage === 0}
            className="btn-outline"
            style={{ padding: '4px 10px', fontSize: '12px', opacity: safePage === 0 ? 0.4 : 1 }}
          >
            &lsaquo; Prev
          </button>
          <span style={{ fontSize: '12px', color: 'var(--vaak-muted-lilac)' }}>
            Page {safePage + 1} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPage(Math.min(totalPages - 1, safePage + 1))}
            disabled={safePage >= totalPages - 1}
            className="btn-outline"
            style={{ padding: '4px 10px', fontSize: '12px', opacity: safePage >= totalPages - 1 ? 0.4 : 1 }}
          >
            Next &rsaquo;
          </button>
        </div>
      )}
    </div>
  );
}

function SingleVideoTile({ trackRef, isHolder, isOverlap, isCompact = false }) {
  const p = trackRef.participant;
  const identity = p.identity;
  const name = p.name || identity;
  const hasVideo = isTrackReference(trackRef) && !trackRef.publication?.isMuted;
  const isLocalCamera = p.isLocal && trackRef.source === Track.Source.Camera;

  let speakerClass = '';
  let badgeText = '';

  if (isHolder) {
    speakerClass = 'status-holder';
    badgeText = '🎤 Token Holder';
  } else if (isOverlap) {
    speakerClass = 'status-overlap';
    badgeText = '💬 Overlap';
  }

  return (
    <div className={`video-tile ${speakerClass}`}>
      {hasVideo ? (
        <VideoTrack trackRef={trackRef} className={isLocalCamera ? 'track-video mirrored' : 'track-video'} />
      ) : (
        <div className="avatar-placeholder" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
          <div className="avatar-circle" style={{
            width: isCompact ? '48px' : '64px',
            height: isCompact ? '48px' : '64px',
            fontSize: isCompact ? '1.1rem' : '1.45rem',
            borderRadius: '50%',
            backgroundColor: '#211526',
            color: '#e8e2e8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 'bold',
            border: '2px solid #d3a376'
          }}>
            {name.substring(0, 2).toUpperCase()}
          </div>
        </div>
      )}

      <div className="tile-overlay" style={{ position: 'absolute', bottom: '8px', left: '10px', right: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', pointerEvents: 'none' }}>
        <span className="tile-name" style={{ fontSize: isCompact ? '11px' : '13px', backgroundColor: 'rgba(16,11,16,0.75)', padding: '3px 8px', borderRadius: '6px', color: '#fff' }}>
          {name} {p.isLocal && '(You)'}
        </span>
        {badgeText && (
          <span className="speaker-badge" style={{
            fontSize: '11px',
            fontWeight: 700,
            padding: '3px 8px',
            borderRadius: '6px',
            backgroundColor: isHolder ? '#d3a376' : '#f59e0b',
            color: '#171019'
          }}>
            {badgeText}
          </span>
        )}
      </div>
    </div>
  );
}
