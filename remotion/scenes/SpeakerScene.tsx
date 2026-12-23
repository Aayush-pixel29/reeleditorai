import React from 'react';
import {
  AbsoluteFill,
  OffthreadVideo,
  interpolate,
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
 * Editorial-contrast speaker scene (AGENTS.md Section 5):
 * - Near-black studio footage with slow push-in across the whole shot.
 * - Small thin sans captions (Poppins/Inter):
 *   - 16:9: Left AND right of the speaker's head at the same time
 *     (e.g. "So what" left, "should I do?" right).
 *   - 9:16: Above AND below the face at the same time.
 * - Words appear one-by-one timed to real speech; the incoming word fades from grey to white.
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
  const sceneDurFrames = Math.max(1, Math.round((scene.to - scene.from) * fps));

  // Slow continuous push-in across the speaker shot
  const scale = interpolate(frame, [0, sceneDurFrames], [scene.zoom, scene.zoom + 0.045], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Group real word timings into natural short phrases (max 6 words, break on pause > 0.6s or punctuation)
  const sceneWords = words.filter(
    (w) => w.endSec >= scene.from && w.startSec <= scene.to
  );

  const phrases: TimedWord[][] = [];
  let current: TimedWord[] = [];
  for (const w of sceneWords) {
    const prev = current[current.length - 1];
    if (
      prev &&
      (current.length >= 6 || w.startSec - prev.endSec > 0.6 || /[.?!।]$/.test(prev.word))
    ) {
      phrases.push(current);
      current = [];
    }
    current.push(w);
  }
  if (current.length > 0) phrases.push(current);

  const activePhrase =
    phrases.find((p) => globalSec >= p[0].startSec - 0.08 && globalSec <= p[p.length - 1].endSec + 0.35) ||
    phrases.filter((p) => p[0].startSec <= globalSec).slice(-1)[0] ||
    [];

  // Split active phrase so left & right (16:9) or top & bottom (9:16) show simultaneously
  const splitIdx = Math.ceil(activePhrase.length / 2);
  const firstHalf = activePhrase.slice(0, splitIdx);
  const secondHalf = activePhrase.slice(splitIdx);

  const renderWord = (w: TimedWord, idx: number) => {
    if (globalSec < w.startSec - 0.04) return null;
    const progress = interpolate(globalSec, [w.startSec - 0.04, w.startSec + 0.16], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    const isFresh = progress < 1;
    return (
      <span
        key={`${w.word}-${w.startSec}-${idx}`}
        style={{
          display: 'inline-block',
          marginRight: '0.28em',
          opacity: interpolate(progress, [0, 1], [0.32, 1]),
          color: isFresh ? '#A8A8AD' : style.inkLight,
          transform: `translateY(${interpolate(progress, [0, 1], [4, 0])}px)`,
        }}
      >
        {w.word}
      </span>
    );
  };

  const baseTextStyle: React.CSSProperties = {
    fontFamily: 'Poppins, Inter, system-ui, sans-serif',
    fontWeight: 300,
    letterSpacing: '-0.015em',
    lineHeight: 1.28,
    textShadow: '0 2px 18px rgba(0,0,0,0.82)',
  };

  const hasVideoSource = Boolean(source) && !/\.(mp3|wav|m4a|ogg|aac)(\?|#|$)/i.test(source);

  return (
    <AbsoluteFill style={{ backgroundColor: style.backgroundDark, overflow: 'hidden' }}>
      {hasVideoSource ? (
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
              filter: 'contrast(1.12) brightness(0.92) saturate(0.88)',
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
              fontFamily="Poppins, Inter, system-ui, sans-serif"
              fontWeight="400"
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

      {isVertical ? (
        /* 9:16 preset: captions ABOVE and BELOW the face simultaneously */
        <>
          <div
            style={{
              ...baseTextStyle,
              position: 'absolute',
              left: 64,
              right: 64,
              top: '18%',
              textAlign: 'center',
              fontSize: 44,
            }}
          >
            {firstHalf.map((w, i) => renderWord(w, i))}
          </div>
          <div
            style={{
              ...baseTextStyle,
              position: 'absolute',
              left: 64,
              right: 64,
              bottom: '20%',
              textAlign: 'center',
              fontSize: 44,
            }}
          >
            {secondHalf.map((w, i) => renderWord(w, i + splitIdx))}
          </div>
        </>
      ) : scene.captionPlacement === 'sides' ? (
        /* 16:9 editorial-contrast: captions LEFT and RIGHT of speaker head simultaneously */
        <>
          <div
            style={{
              ...baseTextStyle,
              position: 'absolute',
              left: 72,
              top: '43%',
              maxWidth: '28%',
              fontSize: 34,
              textAlign: 'left',
            }}
          >
            {firstHalf.map((w, i) => renderWord(w, i))}
          </div>
          <div
            style={{
              ...baseTextStyle,
              position: 'absolute',
              right: 72,
              top: '43%',
              maxWidth: '28%',
              fontSize: 34,
              textAlign: 'right',
            }}
          >
            {secondHalf.map((w, i) => renderWord(w, i + splitIdx))}
          </div>
        </>
      ) : (
        <div
          style={{
            ...baseTextStyle,
            position: 'absolute',
            left: 120,
            right: 120,
            bottom: scene.captionPlacement === 'mic' ? '26%' : 112,
            textAlign: 'center',
            fontSize: 36,
          }}
        >
          {activePhrase.map((w, i) => renderWord(w, i))}
        </div>
      )}
    </AbsoluteFill>
  );
};
