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

type SpeakerSceneProps = {
  scene: Extract<Scene, { type: 'speaker' }>;
  source: string;
  words: TimedWord[];
  style: StyleTokens;
};

export const SpeakerSceneComponent: React.FC<SpeakerSceneProps> = ({
  scene,
  source,
  words,
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isVertical = height > width;
  const globalSec = scene.from + frame / fps;

  // Subtle breathing push-in using damped spring
  const enter = spring({ frame, fps, config: { damping: 200 } });
  const scale = interpolate(enter, [0, 1], [scene.zoom, scene.zoom + 0.04]);

  // Active words revealed inside this scene window
  const sceneWords = words.filter(
    (w) => w.endSec >= scene.from && w.startSec <= scene.to
  );
  const revealed = sceneWords.filter((w) => w.startSec <= globalSec + 0.04);
  const splitPoint = Math.ceil(Math.max(1, revealed.length) / 2);
  const leftPhrase = revealed
    .slice(0, splitPoint)
    .map((w) => w.word)
    .join(' ');
  const rightPhrase = revealed
    .slice(splitPoint)
    .map((w) => w.word)
    .join(' ');

  return (
    <AbsoluteFill style={{ backgroundColor: style.backgroundDark, overflow: 'hidden' }}>
      {source ? (
        <AbsoluteFill
          style={{
            transform: `scale(${scale})`,
            transformOrigin: `${scene.cropX * 100}% ${scene.cropY * 100}%`,
          }}
        >
          <OffthreadVideo
            src={source}
            startFrom={Math.round(scene.from * fps)}
            endAt={Math.round(scene.to * fps)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: `${scene.cropX * 100}% ${scene.cropY * 100}%`,
              filter: 'contrast(1.12) brightness(0.92) saturate(0.9)',
            }}
          />
        </AbsoluteFill>
      ) : (
        /* Clean studio speaker silhouette when rendering without source footage */
        <AbsoluteFill
          style={{
            alignItems: 'center',
            justifyContent: 'center',
            background: `radial-gradient(circle at 50% 42%, #1d1d21 0%, ${style.backgroundDark} 68%)`,
          }}
        >
          <svg width={isVertical ? 420 : 380} height={isVertical ? 520 : 480} viewBox="0 0 380 480">
            <circle cx="190" cy="148" r="76" fill="#232327" stroke="rgba(245,242,235,0.12)" strokeWidth="2" />
            <path d="M56 460 C66 320 120 264 190 264 C260 264 314 320 324 460 Z" fill="#1b1b1f" />
            <rect x="174" y="340" width="32" height="120" rx="16" fill="#0d0d10" />
            <text
              x="190"
              y="156"
              textAnchor="middle"
              fill={style.inkLight}
              opacity={0.45}
              fontSize="26"
              fontFamily="Inter, system-ui, sans-serif"
              fontWeight="500"
            >
              Speaker {scene.who}
            </text>
          </svg>
        </AbsoluteFill>
      )}

      {/* Soft dark studio edge vignette */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 42%, rgba(7,7,8,0.72) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Minimal thin white editorial captions split left & right of head */}
      {scene.captionPlacement === 'sides' && !isVertical ? (
        <>
          <div
            style={{
              position: 'absolute',
              left: 72,
              top: '46%',
              maxWidth: '28%',
              color: style.inkLight,
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 34,
              fontWeight: 400,
              letterSpacing: '-0.01em',
              lineHeight: 1.28,
              opacity: leftPhrase ? 0.96 : 0,
            }}
          >
            {leftPhrase}
          </div>
          <div
            style={{
              position: 'absolute',
              right: 72,
              top: '46%',
              maxWidth: '28%',
              textAlign: 'right',
              color: style.inkLight,
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 34,
              fontWeight: 400,
              letterSpacing: '-0.01em',
              lineHeight: 1.28,
              opacity: rightPhrase ? 0.96 : 0,
            }}
          >
            {rightPhrase}
          </div>
        </>
      ) : (
        <div
          style={{
            position: 'absolute',
            left: isVertical ? 64 : 120,
            right: isVertical ? 64 : 120,
            bottom: isVertical ? 320 : 120,
            textAlign: 'center',
            color: style.inkLight,
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: isVertical ? 46 : 38,
            fontWeight: 400,
            lineHeight: 1.3,
          }}
        >
          {[leftPhrase, rightPhrase].filter(Boolean).join(' ')}
        </div>
      )}
    </AbsoluteFill>
  );
};
