import React from 'react';
import {
  AbsoluteFill,
  OffthreadVideo,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { Scene, StyleTokens } from '../../src/types/timeline';

type OutroSceneProps = {
  scene: Extract<Scene, { type: 'outro' }>;
  source: string;
  style: StyleTokens;
};

/**
 * Dimmed closing frame with configurable creator handle (never hardcoded third-party handle).
 */
export const OutroSceneComponent: React.FC<OutroSceneProps> = ({ scene, source, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 200 } });
  const handle = scene.handle || style.handle || '@cutcraft';
  const hasVideoSource = Boolean(source) && !/\.(mp3|wav|m4a|ogg|aac)(\?|#|$)/i.test(source);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: style.backgroundDark,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      {hasVideoSource && (
        <AbsoluteFill style={{ opacity: 0.22 }}>
          <OffthreadVideo
            src={source}
            startFrom={Math.max(0, Math.round((scene.from - 0.5) * fps))}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(8px)' }}
          />
        </AbsoluteFill>
      )}

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          opacity: enter,
          transform: `translateY(${interpolate(enter, [0, 1], [18, 0])}px)`,
          zIndex: 2,
        }}
      >
        <div
          style={{
            width: 36,
            height: 4,
            borderRadius: 2,
            backgroundColor: style.accent,
          }}
        />
        <div
          style={{
            fontSize: 48,
            fontWeight: 600,
            letterSpacing: '-0.02em',
            color: style.inkLight,
          }}
        >
          {handle}
        </div>
        <div
          style={{
            fontSize: 22,
            color: style.inkLight,
            opacity: 0.65,
          }}
        >
          {scene.cta}
        </div>
      </div>
    </AbsoluteFill>
  );
};
