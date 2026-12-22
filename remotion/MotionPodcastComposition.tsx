import React from 'react';
import { AbsoluteFill, Audio, Sequence, useVideoConfig } from 'remotion';
import type { Timeline } from '../src/types/timeline';
import { BoardSceneComponent } from './scenes/BoardScene';
import { CollageSceneComponent } from './scenes/CollageScene';
import { ImageRevealSceneComponent } from './scenes/ImageRevealScene';
import { OutroSceneComponent } from './scenes/OutroScene';
import { SpeakerSceneComponent } from './scenes/SpeakerScene';
import { SplitSceneComponent } from './scenes/SplitScene';
import { TypographySceneComponent } from './scenes/TypographyScene';

export type MotionPodcastProps = {
  timeline: Timeline;
};

export const MotionPodcastComposition: React.FC<MotionPodcastProps> = ({ timeline }) => {
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill style={{ backgroundColor: timeline.style.backgroundDark }}>
      {/* Audio bed plays cleanly from source when provided */}
      {timeline.source ? <Audio src={timeline.source} /> : null}

      {timeline.scenes.map((scene) => {
        const fromFrame = Math.round(scene.from * fps);
        const durationInFrames = Math.max(1, Math.round((scene.to - scene.from) * fps));

        return (
          <Sequence key={scene.id} from={fromFrame} durationInFrames={durationInFrames}>
            {scene.type === 'speaker' && (
              <SpeakerSceneComponent
                scene={scene}
                source={timeline.source}
                words={timeline.words}
                style={timeline.style}
              />
            )}
            {scene.type === 'split' && (
              <SplitSceneComponent
                scene={scene}
                source={timeline.source}
                words={timeline.words}
                style={timeline.style}
              />
            )}
            {scene.type === 'board' && (
              <BoardSceneComponent scene={scene} style={timeline.style} />
            )}
            {scene.type === 'collage' && (
              <CollageSceneComponent scene={scene} style={timeline.style} />
            )}
            {scene.type === 'image-reveal' && (
              <ImageRevealSceneComponent scene={scene} style={timeline.style} />
            )}
            {scene.type === 'typography' && (
              <TypographySceneComponent scene={scene} style={timeline.style} />
            )}
            {scene.type === 'outro' && (
              <OutroSceneComponent
                scene={scene}
                source={timeline.source}
                style={timeline.style}
              />
            )}
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
