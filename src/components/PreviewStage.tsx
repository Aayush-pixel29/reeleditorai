import React, { useState } from 'react';
import { Check, Code2, Download, Loader2, ShieldCheck, Trash2, Upload } from 'lucide-react';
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
  monitorMode: 'source' | 'rendered';
  onMonitorModeChange: (mode: 'source' | 'rendered') => void;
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
}: PreviewStageProps) {
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);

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

  return (
    <section className="flex flex-col min-h-0 h-full bg-[#141415] p-5 gap-4 overflow-y-auto">
      {/* Top Mode Toggle */}
      <div className="flex items-center justify-between gap-3 shrink-0">
        <div className="inline-flex p-0.5 rounded-lg bg-[#0f0f10] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => onMonitorModeChange('rendered')}
            className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              monitorMode === 'rendered'
                ? 'bg-[#232325] text-[#ededed]'
                : 'text-[#85858b] hover:text-[#ededed]'
            }`}
          >
            Short preview ({renderedClips.length})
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

        {monitorMode === 'rendered' && activeRendered && (
          <span className="text-xs font-mono-tabular text-[#4cc38a]">
            {activeRendered.review.specs.width}×{activeRendered.review.specs.height} ·{' '}
            {activeRendered.review.specs.durationSec.toFixed(1)}s · QA{' '}
            {activeRendered.review.overallScore}/100
          </span>
        )}
      </div>

      {/* Main 9:16 Stage */}
      <div className="flex-1 flex flex-col items-center justify-center min-h-[380px] gap-4">
        {monitorMode === 'rendered' ? (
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
              Your rendered 9:16 Short will appear here. Paste a YouTube link or click Cut on any clip in the chat.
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

        {/* Single-Row Export & Publish Actions for Active Short */}
        {activeRendered && (
          <div className="w-full max-w-[520px] flex flex-wrap items-center justify-center gap-2">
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
              href={activeRendered.mp4Url}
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
