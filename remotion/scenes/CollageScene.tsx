import React from 'react';
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { Scene, StyleTokens } from '../../src/types/timeline';

type CollageSceneProps = {
  scene: Extract<Scene, { type: 'collage' }>;
  style: StyleTokens;
};

/**
 * Editorial collage card matching 4.3–8.2s of the reference:
 * warm off-white (#F5F2EB), HUGE uppercase hero keyword sitting behind a grayscale
 * cutout figure (or crisp geometric SVG placeholder), and idea chips popping from the head.
 */
export const CollageSceneComponent: React.FC<CollageSceneProps> = ({ scene, style }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isVertical = height > width;
  const heroEnter = spring({ frame, fps, config: { damping: 200 } });
  const figureEnter = spring({ frame: Math.max(0, frame - 5), fps, config: { damping: 18 } });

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
      {/* Top Lead Line */}
      {scene.topLabel && (
        <div
          style={{
            position: 'absolute',
            top: isVertical ? '18%' : '14%',
            fontSize: isVertical ? 40 : 34,
            fontWeight: 400,
            letterSpacing: '-0.01em',
            opacity: interpolate(heroEnter, [0, 1], [0, 0.72]),
          }}
        >
          {scene.topLabel}
        </div>
      )}

      {/* Huge Hero Typography BEHIND the cutout figure */}
      <div
        style={{
          fontSize: isVertical ? 128 : 168,
          fontWeight: 900,
          letterSpacing: '-0.04em',
          lineHeight: 0.92,
          textTransform: 'uppercase',
          textAlign: 'center',
          maxWidth: '92%',
          transform: `scale(${interpolate(heroEnter, [0, 1], [0.92, 1])})`,
          color: style.inkDark,
        }}
      >
        {scene.hero}
      </div>

      {/* Popping Idea Chips Rising from the Center */}
      {scene.popItems.slice(0, 3).map((item, idx) => {
        const delay = 10 + idx * 7;
        const pop = spring({ frame: Math.max(0, frame - delay), fps, config: { damping: 14 } });
        const angleX = (idx - 1) * (isVertical ? 220 : 280);
        const targetY = -170 - (idx % 2) * 55;
        return (
          <div
            key={`${item}-${idx}`}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              transform: `translate(calc(-50% + ${angleX * pop}px), calc(-50% + ${targetY * pop}px)) scale(${pop})`,
              padding: '10px 20px',
              borderRadius: 999,
              backgroundColor: idx === 1 ? style.accent : '#FFFFFF',
              color: idx === 1 ? '#FFFFFF' : style.inkDark,
              border: idx === 1 ? 'none' : '1.5px solid rgba(22,22,24,0.16)',
              fontSize: 24,
              fontWeight: 600,
              boxShadow: '0 10px 24px rgba(22,22,24,0.1)',
            }}
          >
            {item}
          </div>
        );
      })}

      {/* Foreground Grayscale Cutout Figure (real cutout URL or clean SVG fallback) */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          transform: `translateY(${interpolate(figureEnter, [0, 1], [90, 0])}px)`,
        }}
      >
        {scene.cutoutUrl ? (
          <Img
            src={scene.cutoutUrl}
            style={{
              height: isVertical ? 820 : 620,
              width: 'auto',
              filter: 'grayscale(1) contrast(1.18)',
            }}
          />
        ) : (
          <svg
            width={isVertical ? 520 : 420}
            height={isVertical ? 600 : 480}
            viewBox="0 0 420 480"
          >
            {/* Seated editorial thinker silhouette */}
            <circle cx="210" cy="118" r="56" fill="#2A2A2E" />
            <path d="M110 380 L142 204 C150 182 178 176 210 176 C242 176 270 182 278 204 L310 380 Z" fill="#161618" />
            <rect x="86" y="366" width="248" height="114" rx="22" fill="#3E3E44" />
            <rect x="116" y="394" width="188" height="86" rx="14" fill="#26262A" />
          </svg>
        )}
      </div>

      {/* Bottom Subtitle */}
      {scene.bottomLabel && (
        <div
          style={{
            position: 'absolute',
            bottom: 42,
            right: 54,
            fontSize: 28,
            fontWeight: 500,
            color: style.inkDark,
            backgroundColor: 'rgba(245,242,235,0.88)',
            padding: '6px 14px',
            borderRadius: 8,
          }}
        >
          {scene.bottomLabel}
        </div>
      )}
    </AbsoluteFill>
  );
};
