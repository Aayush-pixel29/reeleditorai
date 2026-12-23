import React, { useState } from 'react';
import {
  Check,
  Cloud,
  Code2,
  Download,
  ExternalLink,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';

export interface LibraryVideoItem {
  filename: string;
  title: string;
  kind: 'motion' | 'short' | 'proof';
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  qaScore?: number;
  mp4Url: string;
  downloadUrl: string;
  timelineUrl?: string;
  openfilmUrl?: string;
  uploadedUrl?: string;
  uploadedPrivacy?: string;
  createdAt: string;
}

function fmtBytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtDuration(sec: number): string {
  if (!sec || sec <= 0) return '—';
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function fmtDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

interface VideoLibraryViewProps {
  videos: LibraryVideoItem[];
  loading: boolean;
  onRefresh: () => void;
  onDelete: (filename: string) => Promise<void>;
}

export function VideoLibraryView({
  videos,
  loading,
  onRefresh,
  onDelete,
}: VideoLibraryViewProps) {
  const [copiedFile, setCopiedFile] = useState<string | null>(null);
  const [filterKind, setFilterKind] = useState<'all' | 'motion' | 'short' | 'proof'>('all');

  const visible =
    filterKind === 'all' ? videos : videos.filter((v) => v.kind === filterKind);

  const handleShare = async (video: LibraryVideoItem) => {
    const shareUrl = `${window.location.origin}${video.mp4Url}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: video.title, url: shareUrl });
        return;
      }
    } catch {
      // fall through to clipboard
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedFile(video.filename);
      setTimeout(() => setCopiedFile(null), 1800);
    } catch {
      // ignore clipboard refusal
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#141415] p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-medium tracking-tight text-[#ededed]">
              Generated videos ({videos.length})
            </h1>
            <p className="text-xs text-[#85858b]">
              Every rendered MP4 saved locally in exports/ with date, timing, download, and share actions.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex p-0.5 rounded-lg bg-[#0f0f10] border border-white/[0.08]">
              {(['all', 'motion', 'short', 'proof'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterKind(k)}
                  className={`h-7 px-2.5 rounded-md text-xs capitalize cursor-pointer ${
                    filterKind === k
                      ? 'bg-[#232325] text-[#ededed]'
                      : 'text-[#85858b] hover:text-[#ededed]'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              className="h-8 px-3 rounded-lg bg-[#19191b] border border-white/[0.08] hover:border-white/[0.18] text-xs text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                strokeWidth={1.5}
              />
              Refresh
            </button>
            <a
              href="https://github.com/Aayush-pixel29/reeleditorai/actions/workflows/render-motion.yml"
              target="_blank"
              rel="noreferrer"
              className="h-8 px-3 rounded-lg bg-[#ededed] hover:bg-white text-xs font-medium text-[#141415] inline-flex items-center gap-1.5"
            >
              <Cloud className="w-3.5 h-3.5" strokeWidth={1.6} />
              Cloud render (1080p)
            </a>
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="rounded-2xl bg-[#19191b] border border-white/[0.08] p-12 text-center text-xs text-[#85858b]">
            No rendered videos in this view yet. Render a clip or motion timeline in the Studio tab and it will appear here automatically.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visible.map((video) => {
              const isPortrait = video.height > video.width;
              return (
                <article
                  key={video.filename}
                  className="rounded-2xl bg-[#19191b] border border-white/[0.08] overflow-hidden flex flex-col"
                >
                  <div className="bg-black aspect-video flex items-center justify-center relative">
                    <video
                      src={video.mp4Url}
                      controls
                      preload="metadata"
                      className={isPortrait ? 'h-full w-auto' : 'w-full h-full object-cover'}
                    />
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                        <span className="px-2 py-0.5 rounded bg-[#232325] text-amber-400 uppercase tracking-wide">
                          {video.kind}
                        </span>
                        <span className="text-[#85858b]">{fmtDateTime(video.createdAt)}</span>
                      </div>

                      <h2 className="text-xs font-medium text-[#ededed] leading-snug line-clamp-2">
                        {video.title}
                      </h2>

                      <div className="text-[11px] font-mono-tabular text-[#85858b] flex items-center flex-wrap gap-x-2 gap-y-0.5">
                        <span>{fmtDuration(video.durationSec)}</span>
                        {video.width > 0 && (
                          <span>
                            {video.width}×{video.height}
                          </span>
                        )}
                        <span>{fmtBytes(video.sizeBytes)}</span>
                        {typeof video.qaScore === 'number' && (
                          <span className="text-[#4cc38a]">QA {video.qaScore}/100</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-2 border-t border-white/[0.06]">
                      <a
                        href={video.downloadUrl}
                        download={video.filename}
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[#ededed] text-[#141415] hover:bg-white text-[11px] font-medium inline-flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" strokeWidth={1.6} />
                        Download
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleShare(video)}
                        title="Copy share link"
                        className="h-8 px-2.5 rounded-lg bg-[#232325] border border-white/[0.08] hover:border-white/[0.2] text-[11px] text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedFile === video.filename ? (
                          <Check className="w-3.5 h-3.5 text-[#4cc38a]" strokeWidth={1.8} />
                        ) : (
                          <Share2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                        {copiedFile === video.filename ? 'Copied' : 'Share'}
                      </button>
                      {video.openfilmUrl && (
                        <a
                          href={video.openfilmUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open OpenFilm film.html"
                          className="h-8 w-8 rounded-lg bg-[#232325] border border-white/[0.08] flex items-center justify-center text-[#a1a1a6] hover:text-[#ededed]"
                        >
                          <Code2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </a>
                      )}
                      {video.uploadedUrl && (
                        <a
                          href={video.uploadedUrl}
                          target="_blank"
                          rel="noreferrer"
                          title={`View on YouTube (${video.uploadedPrivacy || 'private'})`}
                          className="h-8 w-8 rounded-lg bg-[#232325] border border-white/[0.08] flex items-center justify-center text-[#4cc38a]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDelete(video.filename)}
                        title="Delete video"
                        className="h-8 w-8 rounded-lg bg-[#232325] border border-white/[0.08] flex items-center justify-center text-[#85858b] hover:text-[#e5484d] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
