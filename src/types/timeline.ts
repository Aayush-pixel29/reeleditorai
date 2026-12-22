import { z } from 'zod';

export const AspectRatioSchema = z.enum(['16:9', '9:16']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const TimedWordSchema = z.object({
  word: z.string().min(1),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
});
export type TimedWord = z.infer<typeof TimedWordSchema>;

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

export const BoardSceneSchema = BaseSceneSchema.extend({
  type: z.literal('board'),
  nodes: z.array(BoardNodeSchema).min(2),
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
