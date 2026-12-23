import React, { useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import {
  Check,
  Code2,
  Download,
  Film,
  Loader2,
  Palette,
  ShieldCheck,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { MotionPodcastComposition } from '../../remotion/MotionPodcastComposition';
import type { EditingTemplate } from '../data/templates';
import { TemplatePicker } from './TemplatePicker';
import {
  getCompositionDimensions,
  getTimelineDurationSec,
  type Timeline,
} from '../types/timeline';
import type {
  ClipCandidate,
  FramingLayout,
  PodcastSourceFile,
  RenderedShortRecord,
} from '../types/studio';

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

interface PreviewStageProps {
  monitorMode: 'source' | 'rendered' | 'motion';
  onMonitorModeChange: (mode: 'source' | 'rendered' | 'motion') => void;
  selectedPodcast: PodcastSourceFile | null;
  previewCandidate: ClipCandidate | null;
  activeLayout: FramingLayout;
  renderedClips: RenderedShortRecord[];
  activeRendered: RenderedShortRecord | null;
  onSelectRendered: (id: string) => void;
  onDeleteRendered: (id: string) => void;
  oauthConnected: boolean;
  channelTitle?: string;
  isStaticHost: boolean;
  onUploadActive: () => Promise<void>;
  onApprovePublish: (videoId: string, clipId: string) => Promise<void>;
  timeline: Timeline | null;
  preparingMotion: boolean;
  onGenerateMotion: () => Promise<void>;
  onTimelineChange: (next: Timeline) => void;
  onVideoRendered?: () => void;
  fastLocalMode: boolean;
  onToggleFastLocal: (v: boolean) => void;
  creatingStory: boolean;
  onCreateStory: (prompt: string, language: 'en' | 'hi') => Promise<void>;
}

export function PreviewStage({
  monitorMode,
  onMonitorModeChange,
  selectedPodcast,
  previewCandidate,
  activeLayout,
  renderedClips,
  activeRendered,
  onSelectRendered,
  onDeleteRendered,
  oauthConnected,
  channelTitle,
  isStaticHost,
  onUploadActive,
  onApprovePublish,
  timeline,
  preparingMotion,
  onGenerateMotion,
  onTimelineChange,
  onVideoRendered,
  fastLocalMode,
  onToggleFastLocal,
  creatingStory,
  onCreateStory,
}: PreviewStageProps) {
  const [storyDraft, setStoryDraft] = useState('');
  const [storyLang, setStoryLang] = useState<'en' | 'hi'>('en');
  const playerRef = useRef<PlayerRef | null>(null);
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);

  // Undo Stack for live chat edits against the REAL generated timeline
  const [undoStack, setUndoStack] = useState<Timeline[]>([]);
  const [patchDraft, setPatchDraft] = useState('');
  const [patching, setPatching] = useState(false);
  const [motionRendering, setMotionRendering] = useState(false);
  const [motionResult, setMotionResult] = useState<{ mp4Url: string; mp4Filename: string } | null>(null);
  const [motionError, setMotionError] = useState('');
  const [showTemplates, setShowTemplates] = useState(false);

  const handleSelectTemplate = (tpl: EditingTemplate) => {
    if (!timeline) return;
    setUndoStack((prev) => [...prev, timeline]);
    onTimelineChange({
      ...timeline,
      aspect: tpl.defaultAspect,
      style: {
        id: tpl.id,
        name: tpl.name,
        backgroundDark: tpl.backgroundDark,
        backgroundLight: tpl.backgroundLight,
        inkDark: tpl.inkDark,
        inkLight: tpl.inkLight,
        accent: tpl.accent,
        handle: timeline.style.handle || tpl.handle,
      },
    });
  };

  const dims = timeline ? getCompositionDimensions(timeline.aspect) : { width: 1920, height: 1080 };
  const totalSec = timeline ? getTimelineDurationSec(timeline) : 0;
  const durationInFrames = timeline ? Math.max(1, Math.round(totalSec * timeline.fps)) : 1;

  const previewStart = previewCandidate?.startSec ?? 0;
  const previewEnd = previewCandidate?.endSec ?? Math.min(38, selectedPodcast?.durationSec || 38);

  const handleUpload = async () => {
    setUploading(true);
    try {
      await onUploadActive();
    } finally {
      setUploading(false);
    }
  };

  const handleApprovePublish = async () => {
    if (!activeRendered?.uploadedVideoId) return;
    setPublishing(true);
    try {
      await onApprovePublish(activeRendered.uploadedVideoId, activeRendered.id);
      setConfirmPublish(false);
    } finally {
      setPublishing(false);
    }
  };

  const handlePatchTimeline = async () => {
    const clean = patchDraft.trim();
    if (!clean || !timeline) return;
    setPatching(true);
    setMotionError('');
    try {
      const res = await fetch('/api/timeline/patch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeline, instruction: clean }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMotionError(data.error || 'Could not apply edit.');
        return;
      }
      setUndoStack((prev) => [...prev, timeline]);
      onTimelineChange(data.timeline as Timeline);
      setPatchDraft('');
    } catch {
      setMotionError('Network error patching timeline.');
    } finally {
      setPatching(false);
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    onTimelineChange(prev);
  };

  const handleRenderMotion = async () => {
    if (!timeline) return;
    setMotionRendering(true);
    setMotionError('');
    try {
      const res = await fetch('/api/timeline/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeline }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMotionError(data.error || 'Remotion render failed.');
        return;
      }
      setMotionResult({ mp4Url: data.mp4Url, mp4Filename: data.mp4Filename });
      onVideoRendered?.();
    } catch {
      setMotionError('Network error rendering Remotion composition.');
    } finally {
      setMotionRendering(false);
    }
  };

  return (
    <section className="flex flex-col min-h-0 h-full bg-[#141415] p-5 gap-4 overflow-y-auto">
      {/* Top Mode Toggle */}
      <div className="flex items-center justify-between gap-3 shrink-0 flex-wrap">
        <div className="inline-flex p-0.5 rounded-lg bg-[#0f0f10] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => onMonitorModeChange('motion')}
            className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              monitorMode === 'motion'
                ? 'bg-[#232325] text-[#ededed]'
                : 'text-[#85858b] hover:text-[#ededed]'
            }`}
          >
            Motion scenes{timeline ? ` (${timeline.aspect})` : ''}
          </button>
          <button
            type="button"
            onClick={() => onMonitorModeChange('rendered')}
            className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              monitorMode === 'rendered'
                ? 'bg-[#232325] text-[#ededed]'
                : 'text-[#85858b] hover:text-[#ededed]'
            }`}
          >
            Rendered ({renderedClips.length})
          </button>
          <button
            type="button"
            onClick={() => onMonitorModeChange('source')}
            className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              monitorMode === 'source'
                ? 'bg-[#232325] text-[#ededed]'
                : 'text-[#85858b] hover:text-[#ededed]'
            }`}
          >
            Source span
          </button>
        </div>

        {monitorMode === 'motion' && timeline && (
          <span className="text-xs font-mono-tabular text-[#a1a1a6]">
            {dims.width}×{dims.height} · {totalSec.toFixed(1)}s · {timeline.scenes.length} scenes
          </span>
        )}
        {monitorMode === 'rendered' && activeRendered && (
          <span className="text-xs font-mono-tabular text-[#4cc38a]">
            {activeRendered.review.specs.width}×{activeRendered.review.specs.height} ·{' '}
            {activeRendered.review.specs.durationSec.toFixed(1)}s · QA{' '}
            {activeRendered.review.overallScore}/100
          </span>
        )}
      </div>

      {/* Main Stage */}
      <div className="flex-1 flex flex-col items-center justify-center min-h-[380px] gap-4">
        {monitorMode === 'motion' ? (
          !timeline ? (
            <div className="w-full max-w-[540px] rounded-2xl bg-[#19191b] border border-white/[0.08] p-8 text-center space-y-4">
              <div className="space-y-1.5">
                <h2 className="text-sm font-medium text-[#ededed]">
                  {preparingMotion
                    ? 'Materializing clip & directing scenes...'
                    : previewCandidate
                      ? `Ready to edit "${previewCandidate.title}"`
                      : 'Select a podcast clip to generate a motion edit'}
                </h2>
                <p className="text-xs text-[#85858b] leading-relaxed">
                  {previewCandidate
                    ? `Downloads only ${fmtTime(previewCandidate.startSec)}–${fmtTime(previewCandidate.endSec)} (${Math.round(previewCandidate.endSec - previewCandidate.startSec)}s), extracts word timings, detects shots, and runs the Gemini Director.`
                    : 'Paste a YouTube podcast URL in the chat and pick any viral clip card. No hardcoded demo timeline is shown.'}
                </p>
              </div>
              {previewCandidate && (
                <div className="flex flex-col items-center gap-2.5">
                  <button
                    type="button"
                    disabled={preparingMotion || isStaticHost}
                    onClick={() => void onGenerateMotion()}
                    className="h-9 px-4 rounded-lg bg-[#ededed] text-[#141415] hover:bg-white disabled:opacity-40 text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
                  >
                    {preparingMotion && <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.6} />}
                    {preparingMotion ? 'Directing timeline...' : 'Generate motion edit'}
                  </button>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#85858b] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fastLocalMode}
                      onChange={(e) => onToggleFastLocal(e.target.checked)}
                      className="accent-amber-500"
                    />
                    Fast local mode (skip Gemini 503 wait)
                  </label>
                </div>
              )}

              {/* $0 Animated Story Generator (edge-tts + Remotion motion scenes) */}
              <div className="pt-4 border-t border-white/[0.08] space-y-2 text-left">
                <div className="text-[11px] font-medium text-[#a1a1a6]">
                  Or create a voiced animated story ($0 local edge-tts)
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={storyDraft}
                    onChange={(e) => setStoryDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && storyDraft.trim()) {
                        void onCreateStory(storyDraft.trim(), storyLang);
                      }
                    }}
                    placeholder="e.g. Why discipline beats motivation"
                    className="flex-1 h-9 px-3 rounded-lg bg-[#141415] border border-white/[0.1] text-xs text-[#ededed] placeholder:text-[#85858b] focus:outline-none focus:border-white/[0.25]"
                  />
                  <select
                    value={storyLang}
                    onChange={(e) => setStoryLang(e.target.value as 'en' | 'hi')}
                    aria-label="Story voice language"
                    className="h-9 px-2 rounded-lg bg-[#141415] border border-white/[0.1] text-xs text-[#ededed]"
                  >
                    <option value="en">EN</option>
                    <option value="hi">HI</option>
                  </select>
                  <button
                    type="button"
                    disabled={creatingStory || !storyDraft.trim() || isStaticHost}
                    onClick={() => void onCreateStory(storyDraft.trim(), storyLang)}
                    className="h-9 px-3 rounded-lg bg-[#232325] border border-white/[0.12] hover:border-amber-500/60 text-xs font-medium text-[#ededed] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {creatingStory && <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.6} />}
                    Create
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="w-full max-w-[760px] space-y-3">
            <div className="rounded-2xl overflow-hidden border border-white/[0.1] bg-[#070708]">
              <Player
                ref={playerRef}
                component={MotionPodcastComposition}
                inputProps={{ timeline }}
                durationInFrames={durationInFrames}
                fps={timeline.fps}
                compositionWidth={dims.width}
                compositionHeight={dims.height}
                controls
                style={{
                  width: '100%',
                  maxHeight: timeline.aspect === '9:16' ? '52vh' : '46vh',
                  aspectRatio: timeline.aspect === '9:16' ? '9 / 16' : '16 / 9',
                  margin: '0 auto',
                }}
              />
            </div>

            {/* Clickable Scene Seek Strip + Template Toggle */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setShowTemplates((v) => !v)}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer inline-flex items-center gap-1.5 ${
                  showTemplates
                    ? 'bg-[#232325] border-amber-500/70 text-[#ededed]'
                    : 'bg-[#19191b] border-white/[0.08] text-[#a1a1a6] hover:text-[#ededed]'
                }`}
              >
                <Palette className="w-3.5 h-3.5" strokeWidth={1.5} />
                {timeline.style.name}
              </button>
              {timeline.scenes.map((scene, idx) => (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => playerRef.current?.seekTo(Math.round(scene.from * timeline.fps))}
                  className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[#19191b] border border-white/[0.08] hover:border-amber-500/60 text-left cursor-pointer"
                >
                  <div className="text-[11px] font-medium text-[#ededed]">
                    {idx + 1}. {scene.type}
                  </div>
                  <div className="text-[10px] font-mono-tabular text-[#85858b]">
                    {scene.from.toFixed(1)}s–{scene.to.toFixed(1)}s
                  </div>
                </button>
              ))}
            </div>

            {showTemplates && (
              <TemplatePicker
                activeTemplateId={timeline.style.id}
                onSelectTemplate={handleSelectTemplate}
              />
            )}

            {/* Targeted Chat Edit Bar + Undo + Render Same-Component MP4 */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={patchDraft}
                onChange={(e) => setPatchDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handlePatchTimeline();
                }}
                placeholder='Edit scene: "zoom on guest at 0:11", "switch to 9:16", "handle @yourname"'
                className="flex-1 min-w-[240px] h-9 px-3 rounded-lg bg-[#19191b] border border-white/[0.1] text-xs text-[#ededed] placeholder:text-[#85858b] focus:outline-none focus:border-white/[0.25]"
              />
              <button
                type="button"
                disabled={patching || !patchDraft.trim() || isStaticHost}
                onClick={() => void handlePatchTimeline()}
                className="h-9 px-3 rounded-lg bg-[#232325] border border-white/[0.1] text-xs text-[#ededed] cursor-pointer disabled:opacity-40"
              >
                {patching ? 'Applying...' : 'Apply'}
              </button>
              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                title="Undo last timeline edit"
                className="h-9 px-2.5 rounded-lg bg-[#19191b] border border-white/[0.08] text-xs text-[#a1a1a6] hover:text-[#ededed] cursor-pointer disabled:opacity-30 inline-flex items-center gap-1"
              >
                <Undo2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                disabled={motionRendering || isStaticHost}
                onClick={() => void handleRenderMotion()}
                className="h-9 px-3.5 rounded-lg bg-[#ededed] text-[#141415] hover:bg-white disabled:opacity-40 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                {motionRendering ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Film className="w-3.5 h-3.5" strokeWidth={1.5} />
                )}
                Render MP4
              </button>
              {motionResult && (
                <a
                  href={`${motionResult.mp4Url}?download=1`}
                  download={motionResult.mp4Filename}
                  className="h-9 px-3 rounded-lg bg-[#4cc38a]/15 border border-[#4cc38a]/40 text-xs font-medium text-[#4cc38a] inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Download
                </a>
              )}
            </div>

            {motionError && (
              <div className="text-xs text-[#e5484d]">{motionError}</div>
            )}
            </div>
          )
        ) : monitorMode === 'rendered' ? (
          activeRendered ? (
            <div className="w-full max-w-[320px] aspect-[9/16] rounded-2xl bg-black border border-white/[0.1] overflow-hidden relative">
              <video
                key={activeRendered.mp4Url}
                src={activeRendered.mp4Url}
                controls
                playsInline
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="w-full max-w-[320px] aspect-[9/16] rounded-2xl bg-[#19191b] border border-white/[0.08] flex items-center justify-center p-6 text-center text-xs text-[#85858b]">
              Your rendered Short will appear here. Switch to Motion scenes above to preview the live Remotion timeline.
            </div>
          )
        ) : selectedPodcast ? (
          <div className="w-full max-w-[320px] aspect-[9/16] rounded-2xl bg-[#0f0f10] border border-white/[0.1] overflow-hidden relative flex flex-col justify-center">
            {selectedPodcast.sourceType === 'youtube-link' && selectedPodcast.youtubeId ? (
              <iframe
                key={`${selectedPodcast.youtubeId}-${Math.floor(previewStart)}-${Math.ceil(previewEnd)}`}
                title={selectedPodcast.displayTitle || 'Source podcast'}
                src={`https://www.youtube.com/embed/${selectedPodcast.youtubeId}?start=${Math.max(0, Math.floor(previewStart))}&end=${Math.max(Math.floor(previewStart) + 5, Math.ceil(previewEnd))}&rel=0&modestbranding=1`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                className="w-full aspect-video border-0 bg-black"
              />
            ) : (
              <video
                key={selectedPodcast.localUrl}
                src={selectedPodcast.localUrl}
                controls
                className={`w-full ${activeLayout === 'center' ? 'h-full object-cover' : 'h-auto object-contain'}`}
              />
            )}
            <div className="absolute top-3 left-3 px-2 py-1 rounded bg-black/75 border border-white/[0.1] text-[11px] font-mono-tabular text-[#ededed]">
              {activeLayout} · #t={fmtTime(previewStart)},{fmtTime(previewEnd)}
            </div>
          </div>
        ) : (
          <div className="w-full max-w-[320px] aspect-[9/16] rounded-2xl bg-[#19191b] border border-white/[0.08] flex items-center justify-center p-6 text-center text-xs text-[#85858b]">
            No source podcast loaded yet.
          </div>
        )}

        {/* Single-Row Export & Private-First Publish Gate for Rendered Shorts */}
        {monitorMode !== 'motion' && activeRendered && (
          <div className="w-full max-w-[560px] flex flex-wrap items-center justify-center gap-2">
            {activeRendered.openfilmUrl && (
              <a
                href={activeRendered.openfilmUrl}
                target="_blank"
                rel="noreferrer"
                className="h-9 px-3 rounded-lg bg-[#19191b] border border-white/[0.1] hover:border-white/[0.22] text-xs font-mono-tabular text-[#a1a1a6] hover:text-[#ededed] inline-flex items-center gap-1.5"
              >
                <Code2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                film.html
              </a>
            )}
            <a
              href={`${activeRendered.mp4Url}?download=1`}
              download={activeRendered.mp4Filename}
              className="h-9 px-3 rounded-lg bg-[#19191b] border border-white/[0.1] hover:border-white/[0.22] text-xs text-[#ededed] inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
              MP4
            </a>

            {!activeRendered.uploadedVideoId ? (
              <button
                type="button"
                disabled={!oauthConnected || uploading || isStaticHost}
                onClick={() => void handleUpload()}
                className="h-9 px-3.5 rounded-lg bg-[#ededed] text-[#141415] hover:bg-white disabled:opacity-40 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                {uploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                )}
                {oauthConnected ? `Upload private to ${channelTitle || 'YouTube'}` : 'Connect YouTube'}
              </button>
            ) : activeRendered.uploadedPrivacy === 'public' ? (
              <a
                href={activeRendered.uploadedUrl}
                target="_blank"
                rel="noreferrer"
                className="h-9 px-3.5 rounded-lg bg-[#4cc38a]/15 border border-[#4cc38a]/40 text-xs font-medium text-[#4cc38a] inline-flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" strokeWidth={1.8} />
                Published public
              </a>
            ) : !confirmPublish ? (
              <button
                type="button"
                disabled={!oauthConnected || isStaticHost}
                onClick={() => setConfirmPublish(true)}
                className="h-9 px-3.5 rounded-lg bg-amber-500 text-[#141415] hover:bg-amber-400 disabled:opacity-40 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.8} />
                Approve &amp; Publish
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 p-1 rounded-lg bg-[#19191b] border border-amber-500/50">
                <span className="px-2 text-[11px] text-[#ededed]">Make public now?</span>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => void handleApprovePublish()}
                  className="h-7 px-2.5 rounded-md bg-amber-500 text-[#141415] text-[11px] font-medium cursor-pointer inline-flex items-center gap-1"
                >
                  {publishing && <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.8} />}
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPublish(false)}
                  className="h-7 px-2 rounded-md text-[11px] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Rendered Shorts Strip */}
      {renderedClips.length > 0 && (
        <div className="shrink-0 pt-3 border-t border-white/[0.08] flex gap-2.5 overflow-x-auto pb-1">
          {renderedClips.map((clip) => {
            const selected = activeRendered?.id === clip.id;
            return (
              <div
                key={clip.id}
                onClick={() => {
                  onSelectRendered(clip.id);
                  onMonitorModeChange('rendered');
                }}
                className={`shrink-0 w-[230px] p-2.5 rounded-xl border cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                  selected
                    ? 'bg-[#232325] border-amber-500/60'
                    : 'bg-[#19191b] border-white/[0.07] hover:border-white/[0.16]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#ededed] truncate">
                    {clip.review.youtubeTitle}
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[#85858b]">
                    {clip.review.specs.durationSec.toFixed(0)}s · {clip.captionTheme} · QA{' '}
                    {clip.review.overallScore}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteRendered(clip.id);
                  }}
                  aria-label="Delete Short"
                  className="text-[#85858b] hover:text-[#e5484d] shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
