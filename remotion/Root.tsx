import React from 'react';
import { Composition } from 'remotion';
import { getCompositionDimensions, getTimelineDurationSec } from '../src/types/timeline';
import { MotionPodcastComposition } from './MotionPodcastComposition';
import { REFERENCE_TIMELINE_FULL } from '../tests/fixtures/referenceTimeline';

export const RemotionRoot: React.FC = () => {
  const dims = getCompositionDimensions(REFERENCE_TIMELINE_FULL.aspect);
  const totalSec = getTimelineDurationSec(REFERENCE_TIMELINE_FULL);

  return (
    <Composition
      id="MotionPodcast"
      component={MotionPodcastComposition}
      durationInFrames={Math.round(totalSec * REFERENCE_TIMELINE_FULL.fps)}
      fps={REFERENCE_TIMELINE_FULL.fps}
      width={dims.width}
      height={dims.height}
      defaultProps={{ timeline: REFERENCE_TIMELINE_FULL }}
      calculateMetadata={({ props }) => {
        const d = getCompositionDimensions(props.timeline.aspect);
        const dur = getTimelineDurationSec(props.timeline);
        return {
          width: d.width,
          height: d.height,
          fps: props.timeline.fps,
          durationInFrames: Math.max(1, Math.round(dur * props.timeline.fps)),
        };
      }}
    />
  );
};
