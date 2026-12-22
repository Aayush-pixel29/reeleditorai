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

type ImageRevealSceneProps = {
  scene: Extract<Scene, { type: 'image-reveal' }>;
  style: StyleTokens;
};

/**
 * Matches 25–27.4s of reference: stark warm off-white silhouette with animated
 * accent scribble head, leftWord on left and rightWord on right.
 */
export const ImageRevealSceneComponent: React.FC<ImageRevealSceneProps> = ({ scene, style }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const isVertical = height > width;
  const reveal = spring({ frame, fps, config: { damping: 200 } });
  const scribbleDraw = interpolate(frame, [4, 40], [0, 1], { extrapolateRight: 'clamp' });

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
      {/* Left Keyword */}
      <div
        style={{
          position: 'absolute',
          left: isVertical ? 60 : '12%',
          top: isVertical ? '24%' : '50%',
          transform: `translate(${interpolate(reveal, [0, 1], [-40, 0])}px, -50%)`,
          fontSize: isVertical ? 54 : 62,
          fontWeight: 500,
          letterSpacing: '-0.02em',
          opacity: reveal,
        }}
      >
        {scene.leftWord}
      </div>

      {/* Right Keyword */}
      <div
        style={{
          position: 'absolute',
          right: isVertical ? 60 : '12%',
          top: isVertical ? '76%' : '50%',
          transform: `translate(${interpolate(reveal, [0, 1], [40, 0])}px, -50%)`,
          fontSize: isVertical ? 54 : 62,
          fontWeight: 500,
          letterSpacing: '-0.02em',
          opacity: reveal,
        }}
      >
        {scene.rightWord}
      </div>

      {/* Center Silhouette + Animated Accent Scribble Head */}
      {scene.imageUrl ? (
        <Img
          src={scene.imageUrl}
          style={{
            height: isVertical ? 620 : 540,
            width: 'auto',
            opacity: reveal,
          }}
        />
      ) : (
        <svg width={440} height={540} viewBox="0 0 440 540">
          {/* Shoulders & body silhouette */}
          <path d="M90 540 C100 370 154 316 220 316 C286 316 340 370 350 540 Z" fill={style.inkDark} />
          <circle cx="220" cy="214" r="82" fill={style.inkDark} />
          {/* Animated accent scribble cloud around head */}
          {scene.accentScribble && (
            <path
              d="M150 185 C120 120 200 88 232 142 C258 92 325 130 288 188 C328 214 276 266 234 222 C196 268 128 228 164 176 C198 134 252 162 214 202 C180 232 276 196 254 148"
              fill="none"
              stroke={style.accent}
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="1100"
              strokeDashoffset={1100 * (1 - scribbleDraw)}
            />
          )}
        </svg>
      )}
    </AbsoluteFill>
  );
};
