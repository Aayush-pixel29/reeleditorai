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

/**
 * Editorial speaker scene on dark studio background (#070708).
 * Groups real word timings into short <= 4-word phrase beats that alternate
 * left and right of the speaker's head rather than dumping one giant paragraph.
 */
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

  const enter = spring({ frame, fps, config: { damping: 200 } });
  const scale = interpolate(enter, [0, 1], [scene.zoom, scene.zoom + 0.035]);

  // Slice into 3–4 word editorial phrase beats inside this scene window
  const sceneWords = words.filter(
    (w) => w.endSec >= scene.from && w.startSec <= scene.to
  );
  const beats: { text: string; start: number; end: number; side: 'left' | 'right' }[] = [];
  for (let i = 0; i < sceneWords.length; i += 3) {
    const chunk = sceneWords.slice(i, i + 3);
    beats.push({
      text: chunk.map((w) => w.word).join(' '),
      start: chunk[0].startSec,
      end: chunk[chunk.length - 1].endSec,
      side: beats.length % 2 === 0 ? 'left' : 'right',
    });
  }

  const activeBeat =
    beats.find((b) => globalSec >= b.start - 0.05 && globalSec <= b.end + 0.25) ||
    beats.filter((b) => b.start <= globalSec).slice(-1)[0] ||
    null;

  const showLeft = activeBeat && activeBeat.side === 'left' ? activeBeat.text : '';
  const showRight = activeBeat && activeBeat.side === 'right' ? activeBeat.text : '';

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
            muted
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
            'radial-gradient(ellipse at center, transparent 42%, rgba(7,7,8,0.68) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Anchor-aware phrase captions left & right of head */}
      {scene.captionPlacement === 'sides' && !isVertical ? (
        <>
          <div
            style={{
              position: 'absolute',
              left: 72,
              top: '44%',
              maxWidth: '28%',
              color: style.inkLight,
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 38,
              fontWeight: 500,
              letterSpacing: '-0.02em',
              lineHeight: 1.24,
              textShadow: '0 2px 16px rgba(0,0,0,0.75)',
              opacity: showLeft ? 0.98 : 0,
            }}
          >
            {showLeft}
          </div>
          <div
            style={{
              position: 'absolute',
              right: 72,
              top: '44%',
              maxWidth: '28%',
              textAlign: 'right',
              color: style.inkLight,
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 38,
              fontWeight: 500,
              letterSpacing: '-0.02em',
              lineHeight: 1.24,
              textShadow: '0 2px 16px rgba(0,0,0,0.75)',
              opacity: showRight ? 0.98 : 0,
            }}
          >
            {showRight}
          </div>
        </>
      ) : (
        <div
          style={{
            position: 'absolute',
            left: isVertical ? 64 : 120,
            right: isVertical ? 64 : 120,
            bottom: scene.captionPlacement === 'mic' ? '26%' : isVertical ? 320 : 120,
            textAlign: 'center',
            color: style.inkLight,
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: isVertical ? 48 : 40,
            fontWeight: 500,
            letterSpacing: '-0.015em',
            textShadow: '0 2px 16px rgba(0,0,0,0.8)',
          }}
        >
          {activeBeat?.text || ''}
        </div>
      )}
    </AbsoluteFill>
  );
};
