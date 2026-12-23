import React from 'react';
import {
  AbsoluteFill,
  OffthreadVideo,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { Scene, StyleTokens, TimedWord } from '../../src/types/timeline';

type SplitSceneProps = {
  scene: Extract<Scene, { type: 'split' }>;
  source: string;
  words: TimedWord[];
  style: StyleTokens;
};

export const SplitSceneComponent: React.FC<SplitSceneProps> = ({
  scene,
  source,
  words,
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isVertical = height > width;
  const globalSec = scene.from + frame / fps;

  const enter = spring({ frame, fps, config: { damping: 200 } });
  const seamOpacity = interpolate(enter, [0, 1], [0, 0.25]);

  const activeWords = words
    .filter((w) => w.endSec >= scene.from && w.startSec <= globalSec + 0.04)
    .slice(-7)
    .map((w) => w.word)
    .join(' ');
  const captionText = scene.seamCaption || activeWords;
  const hasVideoSource = Boolean(source) && !/\.(mp3|wav|m4a|ogg|aac)(\?|#|$)/i.test(source);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: style.backgroundDark,
        display: 'flex',
        flexDirection: isVertical ? 'column' : 'row',
      }}
    >
      {/* Pane A */}
      <div
        style={{
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          borderRight: isVertical ? 'none' : `2px solid rgba(245,242,235,${seamOpacity})`,
          borderBottom: isVertical ? `2px solid rgba(245,242,235,${seamOpacity})` : 'none',
        }}
      >
        {hasVideoSource ? (
          <OffthreadVideo
            src={source}
            startFrom={Math.round(scene.from * fps)}
            endAt={Math.round(scene.to * fps)}
            muted
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: `${scene.leftCropX * 100}% 35%`,
              transform: `scale(${scene.zoom})`,
              filter: 'contrast(1.1) brightness(0.92) saturate(0.92)',
            }}
          />
        ) : (
          <AbsoluteFill
            style={{
              background: 'radial-gradient(circle at 50% 44%, #1e1e23 0%, #070708 75%)',
              alignItems: 'center',
              justifyContent: 'center',
              color: style.inkLight,
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 28,
              opacity: 0.55,
            }}
          >
            {scene.leftLabel || 'Host'}
          </AbsoluteFill>
        )}
      </div>

      {/* Pane B */}
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        {hasVideoSource ? (
          <OffthreadVideo
            src={source}
            startFrom={Math.round(scene.from * fps)}
            endAt={Math.round(scene.to * fps)}
            muted
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: `${scene.rightCropX * 100}% 35%`,
              transform: `scale(${scene.zoom})`,
              filter: 'contrast(1.1) brightness(0.92) saturate(0.92)',
            }}
          />
        ) : (
          <AbsoluteFill
            style={{
              background: 'radial-gradient(circle at 50% 44%, #222226 0%, #070708 75%)',
              alignItems: 'center',
              justifyContent: 'center',
              color: style.inkLight,
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 28,
              opacity: 0.55,
            }}
          >
            {scene.rightLabel || 'Guest'}
          </AbsoluteFill>
        )}
      </div>

      {/* Caption floating crisply on the center seam */}
      {captionText ? (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            padding: '10px 22px',
            borderRadius: 10,
            backgroundColor: 'rgba(7, 7, 8, 0.78)',
            border: '1px solid rgba(245, 242, 235, 0.14)',
            color: style.inkLight,
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: isVertical ? 40 : 34,
            fontWeight: 500,
            letterSpacing: '-0.01em',
            textAlign: 'center',
            maxWidth: isVertical ? '84%' : '56%',
          }}
        >
          {captionText}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
