export const MAX_SHORT_SEC = 59;

export type FramingLayout = 'center' | 'split-2up' | 'blur-pad';

export type CaptionLanguageMode = 'auto' | 'hi' | 'en';

export type CaptionTheme = 'amber-bold' | 'clean-white' | 'studio-box' | 'editorial-contrast';

export interface PodcastSourceFile {
  filename: string;
  displayTitle?: string;
  channelTitle?: string;
  sourceType?: 'local-file' | 'youtube-link';
  youtubeId?: string;
  youtubeUrl?: string;
  thumbnailUrl?: string;
  hasTranscript?: boolean;
  localUrl: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
  updatedAt: string;
}

export interface WordTiming {
  word: string;
  startSec: number;
  endSec: number;
}

export interface TranscriptSegment {
  startSec: number;
  endSec: number;
  speaker: string;
  text: string;
  words?: WordTiming[];
}

export interface ClipCandidate {
  id: string;
  rank: number;
  title: string;
  hook: string;
  startSec: number;
  endSec: number;
  viralScore: number;
  whyItWorks: string;
  recommendedLayout: FramingLayout;
  brollPrompt: string;
  youtubeTags: string[];
}

export interface PodcastAnalysis {
  sourceFilename: string;
  durationSec: number;
  episodeSummary: string;
  detectedLanguage: string;
  speakersCount: number;
  modelUsed: string;
  analyzedAt: string;
  transcript: TranscriptSegment[];
  candidates: ClipCandidate[];
}

export interface CaptionCue {
  start: number; // seconds relative to clip start (0..clipDuration)
  end: number;
  text: string;
}

export interface ClipQaReview {
  passed: boolean;
  overallScore: number;
  hookScore: number;
  framingScore: number;
  captionScore: number;
  verdict: string;
  youtubeTitle: string;
  youtubeDescription: string;
  youtubeTags: string[];
  modelUsed: string;
  specs: {
    width: number;
    height: number;
    durationSec: number;
    sizeBytes: number;
    hasAudio: boolean;
  };
}

export interface RenderedShortRecord {
  id: string;
  sourceFilename: string;
  mp4Filename: string;
  mp4Url: string;
  openfilmUrl?: string;
  vttUrl?: string;
  contactSheetUrl?: string;
  brollUrl?: string;
  brollEngine?: 'gemini-veo' | 'gemini-image-motion' | 'none';
  startSec: number;
  endSec: number;
  layout: FramingLayout;
  captionTheme: CaptionTheme;
  cues: CaptionCue[];
  review: ClipQaReview;
  uploadedVideoId?: string;
  uploadedUrl?: string;
  uploadedPrivacy?: 'private' | 'unlisted' | 'public';
  createdAt: string;
}

export type AgentStageId = 'scout' | 'captions' | 'broll' | 'render-qa';

export interface AgentStepState {
  id: AgentStageId;
  name: string;
  role: string;
  status: 'idle' | 'running' | 'done' | 'error';
  detail: string;
}

export interface ChatActivityStep {
  label: string;
  status: 'done' | 'skipped' | 'error';
  detail: string;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  steps?: ChatActivityStep[];
  candidates?: ClipCandidate[];
  podcastTitle?: string;
  renderedClip?: RenderedShortRecord;
  uploaded?: {
    videoId: string;
    url: string;
    privacyStatus: string;
  };
  styleSummary?: string;
  createdAt: string;
}

export interface StyleProfile {
  id: string;
  name: string;
  captionTheme: CaptionTheme;
  recommendedLayout: FramingLayout;
  summary: string;
  sourceFilename?: string;
}
