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

type BoardSceneProps = {
  scene: Extract<Scene, { type: 'board' }>;
  style: StyleTokens;
};

/**
 * 2D editorial idea board on warm off-white (#F5F2EB) with tiles spreading from
 * center, animated SVG connector lines drawing between related ideas, and a
 * virtual camera sliding/zooming between nodes using spring({ damping: 200 }).
 */
export const BoardSceneComponent: React.FC<BoardSceneProps> = ({ scene, style }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();
  const nodes = scene.nodes;

  const spreadProgress = spring({
    frame,
    fps,
    config: { damping: 200 },
  });

  // Virtual camera moves smoothly across nodes over the scene duration
  const segmentLen = Math.max(1, durationInFrames / Math.max(1, nodes.length - 1));
  const segIndex = Math.min(
    Math.max(0, nodes.length - 2),
    Math.floor(frame / segmentLen)
  );
  const localFrame = frame - segIndex * segmentLen;
  const moveProgress = spring({
    frame: localFrame,
    fps,
    config: { damping: 200 },
  });

  const fromNode = nodes[segIndex] || { x: 0, y: 0 };
  const toNode = nodes[Math.min(nodes.length - 1, segIndex + 1)] || fromNode;
  const camX = interpolate(moveProgress, [0, 1], [fromNode.x, toNode.x]);
  const camY = interpolate(moveProgress, [0, 1], [fromNode.y, toNode.y]);
  const camZoom = interpolate(
    frame,
    [0, durationInFrames * 0.45, durationInFrames],
    [0.92, 1.04, 1.08],
    { extrapolateRight: 'clamp' }
  );

  const lineDraw = interpolate(frame, [fps * 0.4, durationInFrames * 0.85], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: style.backgroundLight,
        overflow: 'hidden',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      {/* Subtle architectural dot grid */}
      <AbsoluteFill
        style={{
          backgroundImage: 'radial-gradient(rgba(22,22,24,0.09) 1.5px, transparent 1.5px)',
          backgroundSize: '44px 44px',
          opacity: 0.55,
        }}
      />

      {/* Virtual Camera Canvas */}
      <AbsoluteFill
        style={{
          transform: `translate(${width / 2 - camX * camZoom}px, ${height / 2 - camY * camZoom}px) scale(${camZoom})`,
          transformOrigin: '0 0',
        }}
      >
        {/* Animated connector lines drawing between related ideas */}
        {scene.connectOrder && (
          <svg
            style={{
              position: 'absolute',
              left: -2000,
              top: -2000,
              width: 6000,
              height: 6000,
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            {nodes.slice(0, -1).map((n, i) => {
              const next = nodes[i + 1];
              const dx = next.x - n.x;
              const dy = next.y - n.y;
              const dist = Math.hypot(dx, dy) || 1;
              return (
                <line
                  key={`${n.id}-${next.id}`}
                  x1={n.x + 2000}
                  y1={n.y + 2000}
                  x2={next.x + 2000}
                  y2={next.y + 2000}
                  stroke={style.accent}
                  strokeWidth={3.5}
                  strokeLinecap="round"
                  strokeDasharray={dist}
                  strokeDashoffset={dist * (1 - lineDraw)}
                  opacity={0.78}
                />
              );
            })}
          </svg>
        )}

        {/* Idea Cards / Image Tiles spreading outward from center */}
        {nodes.map((node, i) => {
          const factor = scene.spreadFromCenter ? spreadProgress : 1;
          const x = interpolate(factor, [0, 1], [0, node.x]);
          const y = interpolate(factor, [0, 1], [0, node.y]);
          const isAccent = node.tone === 'accent';

          return (
            <div
              key={node.id}
              style={{
                position: 'absolute',
                left: x,
                top: y,
                transform: 'translate(-50%, -50%)',
                width: 340,
                padding: 20,
                borderRadius: 18,
                backgroundColor: isAccent ? style.accent : '#FFFFFF',
                color: isAccent ? '#FFFFFF' : style.inkDark,
                border: isAccent
                  ? 'none'
                  : '1.5px solid rgba(22, 22, 24, 0.12)',
                boxShadow: '0 18px 40px rgba(22, 22, 24, 0.08)',
              }}
            >
              {node.imageUrl ? (
                <Img
                  src={node.imageUrl}
                  style={{
                    width: '100%',
                    height: 180,
                    objectFit: 'cover',
                    borderRadius: 12,
                    marginBottom: 14,
                  }}
                />
              ) : (
                <div
                  style={{
                    width: '100%',
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: isAccent ? 'rgba(255,255,255,0.4)' : style.accent,
                    marginBottom: 16,
                  }}
                />
              )}
              <div
                style={{
                  fontSize: 13,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  opacity: isAccent ? 0.8 : 0.45,
                  marginBottom: 6,
                }}
              >
                0{i + 1}
              </div>
              <div
                style={{
                  fontSize: 34,
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  lineHeight: 1.15,
                }}
              >
                {node.text}
              </div>
            </div>
          );
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
