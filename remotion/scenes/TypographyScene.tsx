import React from 'react';
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { Scene, StyleTokens } from '../../src/types/timeline';

type TypographySceneProps = {
  scene: Extract<Scene, { type: 'typography' }>;
  style: StyleTokens;
};

/**
 * Matches 27.4–33s of reference: word-by-word lead text on warm off-white (#F5F2EB),
 * transitioning to a letter-spaced hero phrase over subtle layered neural/motif tiles.
 */
export const TypographySceneComponent: React.FC<TypographySceneProps> = ({ scene, style }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();
  const isVertical = height > width;

  const leadWords = scene.leadText.split(/\s+/).filter(Boolean);
  const leadEndFrame = Math.floor(durationInFrames * 0.48);
  const heroProgress = spring({
    frame: Math.max(0, frame - leadEndFrame + 6),
    fps,
    config: { damping: 200 },
  });

  const shownLeadCount = Math.max(
    1,
    Math.min(leadWords.length, Math.ceil(interpolate(frame, [0, leadEndFrame * 0.8], [0, leadWords.length])))
  );

  return (
    <AbsoluteFill
      style={{
        backgroundColor: style.backgroundLight,
        color: style.inkDark,
        fontFamily: 'Inter, system-ui, sans-serif',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {/* Phase 1: Word-by-word lead text */}
      {frame < leadEndFrame && (
        <div
          style={{
            fontSize: isVertical ? 52 : 58,
            fontWeight: 400,
            letterSpacing: '-0.02em',
            textAlign: 'center',
            padding: '0 80px',
          }}
        >
          {leadWords.slice(0, shownLeadCount).join(' ')}
        </div>
      )}

      {/* Phase 2: Subtle motif cards behind letter-spaced hero phrase */}
      {frame >= leadEndFrame - 6 && (
        <>
          <div
            style={{
              display: 'flex',
              gap: 24,
              position: 'absolute',
              opacity: heroProgress * 0.3,
              transform: `scale(${interpolate(heroProgress, [0, 1], [0.88, 1])})`,
            }}
          >
            {scene.motifLabels.slice(0, 3).map((label, idx) => (
              <div
                key={label}
                style={{
                  width: isVertical ? 220 : 280,
                  height: isVertical ? 220 : 280,
                  borderRadius: 20,
                  backgroundColor: idx === 1 ? style.accent : '#DEDAD0',
                  display: 'flex',
                  alignItems: 'flex-end',
                  padding: 18,
                  color: idx === 1 ? '#FFFFFF' : style.inkDark,
                  fontSize: 18,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                }}
              >
                {label}
              </div>
            ))}
          </div>

          <div
            style={{
              fontSize: isVertical ? 60 : 72,
              fontWeight: 700,
              letterSpacing: `${interpolate(heroProgress, [0, 1], [0.02, 0.14])}em`,
              textTransform: 'lowercase',
              textAlign: 'center',
              padding: '0 64px',
              opacity: heroProgress,
              color: style.inkDark,
              zIndex: 2,
            }}
          >
            {scene.heroPhrase}
          </div>
        </>
      )}
    </AbsoluteFill>
  );
};
