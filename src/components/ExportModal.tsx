import React, { useState } from 'react';
import {
  X,
  Download,
  Film,
  CheckCircle2,
  Copy,
  Check,
  Send,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { supportsWebCodecsMp4 } from '../engine/mp4Exporter';

export interface ExportRequestConfig {
  id: number;
  format: 'mp4' | 'webm';
  resolution: '720p' | '1080p';
}

export interface ExportStatusState {
  exporting: boolean;
  progress: number;
  message: string;
  lastFileName?: string;
  lastFileSizeMb?: string;
  stagedLocalPath?: string;
  error?: string;
}

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  caption: string;
  hashtags: string[];
  exportState: ExportStatusState;
  onStartExport: (format: 'mp4' | 'webm', resolution: '720p' | '1080p') => void;
  onCancelExport: () => void;
  onOpenYouTubeMcp: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  title,
  caption,
  hashtags,
  exportState,
  onStartExport,
  onCancelExport,
  onOpenYouTubeMcp,
}) => {
  const webCodecsAvailable = supportsWebCodecsMp4();
  const [format, setFormat] = useState<'mp4' | 'webm'>(webCodecsAvailable ? 'mp4' : 'webm');
  const [resolution, setResolution] = useState<'720p' | '1080p'>('1080p');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const fullCaption = `${caption}\n\n${hashtags.join(' ')}`.trim();

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(fullCaption);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const isDone = !exportState.exporting && exportState.progress === 100 && !exportState.error;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#10141D] border border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Export YouTube Short</h2>
              <p className="text-[11px] text-slate-400 truncate max-w-[260px]">{title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exportState.exporting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Format Selector */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-2">Video Format</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={exportState.exporting || !webCodecsAvailable}
                onClick={() => setFormat('mp4')}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                  format === 'mp4'
                    ? 'bg-amber-500/12 border-amber-500 text-amber-200'
                    : 'bg-[#0B0E14] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold flex items-center justify-between">
                  <span>MP4 (H.264)</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                    Shorts Ready
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  YouTube Shorts, Reels &amp; iOS compatible · Fast local render
                </p>
              </button>

              <button
                type="button"
                disabled={exportState.exporting}
                onClick={() => setFormat('webm')}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                  format === 'webm'
                    ? 'bg-amber-500/12 border-amber-500 text-amber-200'
                    : 'bg-[#0B0E14] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">WebM (VP9/Opus)</div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Universal browser fallback · Live stream capture
                </p>
              </button>
            </div>
          </div>

          {/* Resolution Selector */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-2">Resolution (9:16)</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={exportState.exporting}
                onClick={() => setResolution('1080p')}
                className={`px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  resolution === '1080p'
                    ? 'bg-amber-500/12 border-amber-500 text-amber-200'
                    : 'bg-[#0B0E14] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">1080 × 1920 Full HD</div>
                <div className="text-[11px] text-slate-400">Crisp YouTube Shorts standard</div>
              </button>
              <button
                type="button"
                disabled={exportState.exporting}
                onClick={() => setResolution('720p')}
                className={`px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  resolution === '720p'
                    ? 'bg-amber-500/12 border-amber-500 text-amber-200'
                    : 'bg-[#0B0E14] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">720 × 1280 Fast HD</div>
                <div className="text-[11px] text-slate-400">Smaller file · 2× faster encode</div>
              </button>
            </div>
          </div>

          {/* Progress / Error / Done Status */}
          {(exportState.exporting || exportState.error || isDone) && (
            <div
              className={`p-3.5 rounded-xl border space-y-2 ${
                exportState.error
                  ? 'bg-red-500/10 border-red-500/30 text-red-200'
                  : isDone
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-[#0B0E14] border-slate-800 text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 font-medium">
                  {exportState.exporting && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />}
                  {isDone && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                  {exportState.error && <AlertCircle className="w-4 h-4 text-red-400" />}
                  <span className="truncate">{exportState.error || exportState.message}</span>
                </span>
                {exportState.exporting && (
                  <span className="font-mono-tabular text-amber-300 shrink-0">{exportState.progress}%</span>
                )}
              </div>
              {exportState.exporting && (
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-[width] duration-150"
                    style={{ width: `${exportState.progress}%` }}
                  />
                </div>
              )}
              {isDone && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyCaption}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-slate-800 text-slate-100 hover:bg-slate-700 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Description copied' : 'Copy Description'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenYouTubeMcp();
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Publish to YouTube
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2 pt-1">
            {exportState.exporting ? (
              <button
                type="button"
                onClick={onCancelExport}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-red-500/40 bg-red-500/10 text-red-200 hover:bg-red-500/20 cursor-pointer"
              >
                Cancel Export
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => onStartExport(format, resolution)}
                  className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Render &amp; Save .{format.toUpperCase()} (0 Tokens)
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
