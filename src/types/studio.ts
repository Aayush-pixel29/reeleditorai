export type StudioTab = 'story' | 'raw' | 'feed' | 'trends' | 'mcp' | 'settings';

export type AgentRoleId = 'writer' | 'editor' | 'reviewer' | 'raw-stylist' | 'trend-watcher';

export type AgentProviderMode = 'auto' | 'gemini' | 'ollama' | 'local';

export interface AgentProfile {
  id: AgentRoleId;
  name: string;
  roleTitle: string;
  description: string;
  enabled: boolean;
  provider: AgentProviderMode;
  systemPrompt: string;
  skills: string[];
}

export interface AgentRunStep {
  agentId: AgentRoleId;
  agentName: string;
  status: 'idle' | 'running' | 'done' | 'error';
  summary: string;
  tokensUsed: number;
}

export interface ReelReviewReport {
  overallScore: number; // 0-100
  hookScore: number; // 0-10
  pacingScore: number; // 0-10
  safeZoneScore: number; // 0-10
  seoScore: number; // 0-10
  verdict: string;
  strengths: string[];
  fixes: string[];
}

export interface ViralTrendReport {
  generatedAt: string;
  source: 'youtube-mcp' | 'reference-notes' | 'local-benchmark';
  winningHooks: string[];
  topTopics: string[];
  optimalDurationSec: number;
  recommendedStyle: CartoonStyle;
  recommendedFont: string;
  recommendedMusic: MusicTrackId;
  managementSummary: string;
  suggestedBriefs: {
    title: string;
    prompt: string;
    style: CartoonStyle;
    reason: string;
  }[];
}

export interface StorageConfig {
  mode: 'local-tunnel' | 'supabase' | 'manual';
  tunnelBaseUrl: string;
  supabaseUrl: string;
  supabaseBucket: string;
  supabaseAnonKey: string;
}

export type CartoonStyle =
  | 'lofi-anime'
  | 'paper-cutout'
  | 'retro-comic'
  | 'flat-vector'
  | 'pastel-storybook';

export type SceneBackdrop =
  | 'tokyo-rain'
  | 'midnight-cafe'
  | 'metro-station'
  | 'rooftop-sunset'
  | 'forest-lanterns'
  | 'neon-alley'
  | 'cozy-bedroom'
  | 'desert-highway'
  | 'space-nebula'
  | 'snowy-temple'
  | 'ocean-sunset';

export type CharacterArchetype =
  | 'robot'
  | 'fox'
  | 'detective'
  | 'cat'
  | 'traveler'
  | 'astronaut'
  | 'ninja'
  | 'wizard'
  | 'chef';

export type CharacterAction =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'float'
  | 'think'
  | 'celebrate';

export type CharacterMood =
  | 'curious'
  | 'happy'
  | 'determined'
  | 'surprised'
  | 'calm'
  | 'mysterious';

export type CameraMotion =
  | 'zoom-in'
  | 'zoom-out'
  | 'pan-left'
  | 'pan-right'
  | 'gentle-float'
  | 'dramatic-push';

export type WeatherEffect = 'none' | 'rain' | 'fireflies' | 'snow' | 'sparkles' | 'speedlines';

export type SubtitleAnimation = 'pop' | 'fade' | 'slide-up' | 'karaoke' | 'typewriter';

export type SubtitleBoxStyle = 'none' | 'shadow' | 'solid-box' | 'highlight-word' | 'outline-bold';

export type SubtitlePosition = 'top' | 'center' | 'bottom';

export type MusicTrackId =
  | 'none'
  | 'midnight-lofi'
  | 'indie-upbeat'
  | 'mystery-pulse'
  | 'warm-acoustic'
  | 'retro-synth'
  | 'cartoon-plucks'
  | 'custom';

export interface FontOption {
  id: string;
  label: string;
  family: string;
  vibe: string;
  weight: number;
}

export interface SubtitleCue {
  id: string;
  start: number; // seconds
  end: number;   // seconds
  text: string;
  speaker?: string;
}

export interface TextOverlay {
  id: string;
  text: string;
  x: number; // 0 to 100 percentage
  y: number; // 0 to 100 percentage
  fontSize: number;
  fontFamily: string;
  color: string;
  start: number;
  end: number;
  uppercase: boolean;
}

export interface SubtitleStyle {
  fontFamily: string;
  fontSize: number;
  color: string;
  accentColor: string;
  strokeColor: string;
  strokeWidth: number;
  boxStyle: SubtitleBoxStyle;
  position: SubtitlePosition;
  animation: SubtitleAnimation;
  uppercase: boolean;
}

export interface ColorGrade {
  preset: 'none' | 'cinematic-warm' | 'noir-contrast' | 'vintage-film' | 'vibrant-reel' | 'cool-midnight';
  brightness: number; // 50 - 150 (100 default)
  contrast: number;   // 50 - 160 (100 default)
  saturation: number; // 0 - 180 (100 default)
  warmth: number;     // -40 to 40 (0 default)
  vignette: number;   // 0 to 100
  zoom: number;       // 1.0 to 1.6
}

export interface AudioMix {
  trackId: MusicTrackId;
  customAudioName?: string;
  customAudioUrl?: string;
  musicVolume: number; // 0 to 1
  videoVolume: number; // 0 to 1
  fadeIn: boolean;
  fadeOut: boolean;
}

export interface CartoonScene {
  id: string;
  duration: number; // seconds
  backdrop: SceneBackdrop;
  character: CharacterArchetype;
  secondaryCharacter?: CharacterArchetype | 'none';
  mood: CharacterMood;
  action?: CharacterAction;
  camera: CameraMotion;
  weather: WeatherEffect;
  palette: [string, string, string]; // sky/bg, mid, accent
  prop: 'vinyl' | 'lantern' | 'ramen' | 'key' | 'umbrella' | 'letter' | 'compass' | 'none';
  narration: string;
  headline?: string;
}

export interface StoryPart {
  id: string;
  partNumber: number;
  title: string;
  hook: string;
  cliffhanger: string;
  caption: string;
  hashtags: string[];
  scenes: CartoonScene[];
  subtitles: SubtitleCue[];
  overlays: TextOverlay[];
}

export interface StorySeries {
  id: string;
  title: string;
  premise: string;
  style: CartoonStyle;
  characterName: string;
  characterArchetype: CharacterArchetype;
  createdAt: string;
  source: 'ai-low-token' | 'local-zero-token' | 'preset';
  tokensUsed: number;
  parts: StoryPart[];
  subtitleStyle: SubtitleStyle;
  colorGrade: ColorGrade;
  audioMix: AudioMix;
}

export interface RawVideoProject {
  id: string;
  title: string;
  videoUrl: string | null;
  videoName: string;
  isSampleClip: boolean;
  duration: number;
  trimStart: number;
  trimEnd: number;
  playbackRate: number;
  subtitles: SubtitleCue[];
  overlays: TextOverlay[];
  subtitleStyle: SubtitleStyle;
  colorGrade: ColorGrade;
  audioMix: AudioMix;
  appliedCommands: string[];
  caption: string;
  hashtags: string[];
}

export interface TokenUsageStats {
  sessionPromptTokens: number;
  sessionOutputTokens: number;
  callsCount: number;
  localZeroTokenRuns: number;
  estimatedSavedTokens: number;
}

export interface McpToolInfo {
  name: string;
  description?: string;
}

export interface McpConfig {
  serverUrl: string;
  authToken: string;
  channelHandle: string;
  igAccountHandle?: string;
  defaultVisibility: 'public' | 'unlisted' | 'private';
  defaultCaptionStyle: 'story-hook' | 'minimal' | 'seo-rich';
  autoIncludePartNumber: boolean;
}
