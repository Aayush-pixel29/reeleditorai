import { z } from 'zod';

export const AspectRatioSchema = z.enum(['16:9', '9:16']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const TimedWordSchema = z.object({
  word: z.string().min(1),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  speaker: z.string().optional(),
});
export type TimedWord = z.infer<typeof TimedWordSchema>;

export const SpeakerTurnSchema = z.object({
  speaker: z.string().min(1),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
});
export type SpeakerTurn = z.infer<typeof SpeakerTurnSchema>;

export const ShotBoundarySchema = z.object({
  start: z.number().min(0),
  end: z.number().min(0),
});

export const FaceTrackPointSchema = z.object({
  time: z.number().min(0),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});

export const VisualAnalysisSchema = z.object({
  shots: z.array(ShotBoundarySchema).default([]),
  faces: z
    .array(
      z.object({
        speaker: z.string(),
        track: z.array(FaceTrackPointSchema),
      })
    )
    .default([]),
  faceTrackingAvailable: z.boolean().default(false),
});
export type VisualAnalysis = z.infer<typeof VisualAnalysisSchema>;

export const ReferenceStyleProfileSchema = z.object({
  aspect: AspectRatioSchema.default('16:9'),
  fps: z.number().int().min(24).max(60).default(30),
  sceneGrammar: z
    .array(
      z.object({
        type: z.enum([
          'speaker',
          'split',
          'collage',
          'board',
          'image-reveal',
          'typography',
          'outro',
        ]),
        durationRange: z.tuple([z.number(), z.number()]),
        background: z.enum(['dark', 'light']),
        captionPlacement: z.array(z.string()).optional(),
        preferredMotion: z.array(z.string()).optional(),
        assetBehavior: z.array(z.string()).optional(),
      })
    )
    .default([]),
  typography: z
    .object({
      family: z.string().default('Inter, system-ui, sans-serif'),
      weights: z.array(z.number()).default([400, 700, 900]),
      casing: z.string().default('mixed'),
      maxWordsPerBeat: z.number().int().min(1).max(8).default(4),
      placements: z.array(z.string()).default(['left-head', 'right-head', 'seam', 'center']),
    })
    .default({
      family: 'Inter, system-ui, sans-serif',
      weights: [400, 700, 900],
      casing: 'mixed',
      maxWordsPerBeat: 4,
      placements: ['left-head', 'right-head', 'seam', 'center'],
    }),
  cameraGrammar: z
    .object({
      movement: z.enum(['pan', 'zoom', 'pan-zoom']).default('pan-zoom'),
      maxZoom: z.number().min(1).max(1.5).default(1.12),
      preferredEasing: z.string().default('spring'),
    })
    .default({
      movement: 'pan-zoom',
      maxZoom: 1.12,
      preferredEasing: 'spring',
    }),
  colorGrammar: z
    .object({
      darkBackground: z.string().default('#070708'),
      lightBackground: z.string().default('#F5F2EB'),
      primaryText: z.string().default('#161618'),
      accent: z.string().default('#D9483B'),
    })
    .default({
      darkBackground: '#070708',
      lightBackground: '#F5F2EB',
      primaryText: '#161618',
      accent: '#D9483B',
    }),
  transitionGrammar: z
    .object({
      hardCut: z.boolean().default(true),
      flash: z.boolean().default(false),
      blur: z.boolean().default(true),
    })
    .default({
      hardCut: true,
      flash: false,
      blur: true,
    }),
  sampledFramesCount: z.number().int().min(0).default(0),
});
export type ReferenceStyleProfile = z.infer<typeof ReferenceStyleProfileSchema>;

export const AssetPlanItemSchema = z.object({
  sceneId: z.string(),
  assetType: z.enum(['editorial-cutout', 'editorial-illustration', 'concept-image', 'svg-fallback']),
  description: z.string(),
  source: z.enum(['generated', 'local', 'svg']),
  transparent: z.boolean().default(false),
  url: z.string().optional(),
});
export type AssetPlanItem = z.infer<typeof AssetPlanItemSchema>;

export const StyleTokensSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  backgroundDark: z.string().default('#070708'),
  backgroundLight: z.string().default('#F5F2EB'),
  inkDark: z.string().default('#161618'),
  inkLight: z.string().default('#F5F2EB'),
  accent: z.string().default('#D9483B'),
  handle: z.string().default('@cutcraft'),
});
export type StyleTokens = z.infer<typeof StyleTokensSchema>;

const BaseSceneSchema = z.object({
  id: z.string().min(1),
  from: z.number().min(0),
  to: z.number().min(0),
});

export const SpeakerSceneSchema = BaseSceneSchema.extend({
  type: z.literal('speaker'),
  who: z.string().default('A'),
  captionPlacement: z.enum(['sides', 'lower', 'mic']).default('sides'),
  cropX: z.number().min(0).max(1).default(0.5),
  cropY: z.number().min(0).max(1).default(0.4),
  zoom: z.number().min(1).max(2.2).default(1.0),
});

export const SplitSceneSchema = BaseSceneSchema.extend({
  type: z.literal('split'),
  leftLabel: z.string().optional(),
  rightLabel: z.string().optional(),
  leftCropX: z.number().min(0).max(1).default(0.28),
  rightCropX: z.number().min(0).max(1).default(0.72),
  seamCaption: z.string().optional(),
  zoom: z.number().min(1).max(1.8).default(1.0),
});

export const BoardNodeSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  x: z.number(),
  y: z.number(),
  imageUrl: z.string().optional(),
  tone: z.enum(['dark', 'accent', 'muted']).default('dark'),
});
export type BoardNode = z.infer<typeof BoardNodeSchema>;

export const CameraKeyframeSchema = z.object({
  at: z.number().min(0),
  x: z.number(),
  y: z.number(),
  scale: z.number().min(0.4).max(2.5).default(1),
});
export type CameraKeyframe = z.infer<typeof CameraKeyframeSchema>;

export const BoardSceneSchema = BaseSceneSchema.extend({
  type: z.literal('board'),
  nodes: z.array(BoardNodeSchema).min(2),
  camera: z
    .object({
      keyframes: z.array(CameraKeyframeSchema).min(1),
    })
    .optional(),
  connectOrder: z.boolean().default(true),
  spreadFromCenter: z.boolean().default(true),
});

export const CollageSceneSchema = BaseSceneSchema.extend({
  type: z.literal('collage'),
  hero: z.string().min(1),
  topLabel: z.string().optional(),
  bottomLabel: z.string().optional(),
  cutoutUrl: z.string().optional(),
  popItems: z.array(z.string()).default(['idea', 'spark', 'note']),
});

export const ImageRevealSceneSchema = BaseSceneSchema.extend({
  type: z.literal('image-reveal'),
  leftWord: z.string().min(1),
  rightWord: z.string().min(1),
  accentScribble: z.boolean().default(true),
  imageUrl: z.string().optional(),
});

export const TypographySceneSchema = BaseSceneSchema.extend({
  type: z.literal('typography'),
  leadText: z.string().min(1),
  heroPhrase: z.string().min(1),
  assetUrl: z.string().optional(),
  motifLabels: z.array(z.string()).default(['memory', 'pattern', 'network']),
});

export const OutroSceneSchema = BaseSceneSchema.extend({
  type: z.literal('outro'),
  handle: z.string().min(1).default('@cutcraft'),
  cta: z.string().default('Follow for daily breakdowns'),
});

export const SceneSchema = z.discriminatedUnion('type', [
  SpeakerSceneSchema,
  SplitSceneSchema,
  BoardSceneSchema,
  CollageSceneSchema,
  ImageRevealSceneSchema,
  TypographySceneSchema,
  OutroSceneSchema,
]);
export type Scene = z.infer<typeof SceneSchema>;

export const TimelineSchema = z
  .object({
    aspect: AspectRatioSchema.default('16:9'),
    fps: z.number().int().min(24).max(60).default(30),
    source: z.string().default(''),
    clipTitle: z.string().optional(),
    sourceStartSec: z.number().min(0).optional(),
    sourceEndSec: z.number().min(0).optional(),
    style: StyleTokensSchema.default({
      id: 'editorial-warm',
      name: 'Editorial Warm',
      backgroundDark: '#070708',
      backgroundLight: '#F5F2EB',
      inkDark: '#161618',
      inkLight: '#F5F2EB',
      accent: '#D9483B',
      handle: '@cutcraft',
    }),
    words: z.array(TimedWordSchema).default([]),
    speakerTurns: z.array(SpeakerTurnSchema).optional(),
    assets: z.array(AssetPlanItemSchema).optional(),
    scenes: z.array(SceneSchema).min(1),
  })
  .superRefine((timeline, ctx) => {
    const EPS = 0.05;
    const sorted = [...timeline.scenes].sort((a, b) => a.from - b.from);

    if (sorted[0].from > EPS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Timeline must start at 0s (first scene "${sorted[0].id}" starts at ${sorted[0].from}s).`,
        path: ['scenes', 0, 'from'],
      });
    }

    for (let i = 0; i < sorted.length; i += 1) {
      const s = sorted[i];
      if (s.to <= s.from) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Scene "${s.id}" has invalid range [${s.from}, ${s.to}] (to must be > from).`,
          path: ['scenes', i, 'to'],
        });
      }
      if (s.type === 'board' && s.camera?.keyframes) {
        const sceneDur = s.to - s.from;
        s.camera.keyframes.forEach((kf, kIdx) => {
          if (kf.at > sceneDur + EPS) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Board scene "${s.id}" camera keyframe #${kIdx + 1} (at=${kf.at}s) exceeds scene duration (${sceneDur.toFixed(2)}s).`,
              path: ['scenes', i, 'camera', 'keyframes', kIdx, 'at'],
            });
          }
        });
      }
      if (i > 0) {
        const prev = sorted[i - 1];
        if (s.from < prev.to - EPS) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Scene "${s.id}" (${s.from}s) overlaps previous scene "${prev.id}" (ends at ${prev.to}s).`,
            path: ['scenes', i, 'from'],
          });
        } else if (s.from > prev.to + EPS) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Gap of ${(s.from - prev.to).toFixed(2)}s between "${prev.id}" (${prev.to}s) and "${s.id}" (${s.from}s).`,
            path: ['scenes', i, 'from'],
          });
        }
      }
    }
  });

export type Timeline = z.infer<typeof TimelineSchema>;

export const JobStageSchema = z.enum([
  'INGEST',
  'TRANSCRIBE',
  'DIARIZE',
  'ANALYZE_VISUALS',
  'ANALYZE_REFERENCE',
  'DIRECT',
  'PLAN_ASSETS',
  'GENERATE_ASSETS',
  'RENDER_PREVIEW',
  'QA',
  'RENDER_FINAL',
  'UPLOAD_PRIVATE',
  'AWAIT_APPROVAL',
  'PUBLISH',
]);
export type JobStage = z.infer<typeof JobStageSchema>;

export function getTimelineDurationSec(timeline: Timeline): number {
  return Math.max(...timeline.scenes.map((s) => s.to), 1);
}

export function getCompositionDimensions(aspect: AspectRatio): { width: number; height: number } {
  return aspect === '9:16'
    ? { width: 1080, height: 1920 }
    : { width: 1920, height: 1080 };
}

export function validateTimeline(raw: unknown): Timeline {
  return TimelineSchema.parse(raw);
}
