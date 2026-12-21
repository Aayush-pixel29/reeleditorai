import React, { useRef, useState } from 'react';
import { Upload, Wand2, Cpu, Scissors, RotateCcw, AlertTriangle, Sparkles } from 'lucide-react';
import { RawVideoProject } from '../types/studio';

interface RawEditorPanelProps {
  project: RawVideoProject;
  engineMode: 'ai' | 'local';
  onEngineModeChange: (mode: 'ai' | 'local') => void;
  onUploadVideo: (file: File) => void;
  onResetSample: () => void;
  onUpdateProject: (updater: (prev: RawVideoProject) => RawVideoProject) => void;
  onRunEditPrompt: (instruction: string, forceLocal?: boolean) => Promise<void>;
  onMatchReferenceStyle: (presetId: string, referenceNotes: string) => void;
  isProcessing: boolean;
  errorState: { message: string; canFallbackLocal: boolean } | null;
  onClearError: () => void;
}

const QUICK_EDIT_PROMPTS = [
  'Trim first 2s, warm cinematic grade, yellow Bebas Neue karaoke captions, lofi beat',
  'Speed 1.25x, noir contrast, bold white Oswald subtitles, mystery pulse music',
  'Zoom 1.2, vintage 35mm film grade, add text "DAY ONE", warm acoustic music',
];

const SPEED_OPTIONS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];

export const RawEditorPanel: React.FC<RawEditorPanelProps> = ({
  project,
  engineMode,
  onEngineModeChange,
  onUploadVideo,
  onResetSample,
  onUpdateProject,
  onRunEditPrompt,
  onMatchReferenceStyle,
  isProcessing,
  errorState,
  onClearError,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [instruction, setInstruction] = useState('');
  const [refPreset, setRefPreset] = useState('fast-hook-viral');
  const [refNotes, setRefNotes] = useState('');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadVideo(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim() || isProcessing) return;
    await onRunEditPrompt(instruction, engineMode === 'local');
    setInstruction('');
  };

  return (
    <aside className="w-full lg:w-[320px] xl:w-[340px] shrink-0 border-r border-slate-800/90 bg-[#10141D] flex flex-col h-full overflow-y-auto">
      {/* Raw Video Source */}
      <div className="p-4 border-b border-slate-800/80">
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-sm font-semibold text-slate-100">Raw Footage</h2>
          {!project.isSampleClip && (
            <button
              type="button"
              onClick={onResetSample}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Use Sample
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/*"
          onChange={handleFileChange}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-700 bg-[#0B0E14] text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300 transition-colors cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          Upload Raw MP4 / WebM / MOV
        </button>

        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
          <span className="truncate max-w-[200px]">{project.videoName}</span>
          <span className="font-mono-tabular shrink-0">{project.duration.toFixed(1)}s</span>
        </div>
      </div>

      {/* Prompt-Assisted Editor */}
      <div className="p-4 border-b border-slate-800/80">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-xs font-semibold text-slate-200">Prompt Edit Assistant</h3>
          <div className="flex items-center p-0.5 bg-[#0B0E14] border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => onEngineModeChange('ai')}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                engineMode === 'ai'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Low-Token AI
            </button>
            <button
              type="button"
              onClick={() => onEngineModeChange('local')}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                engineMode === 'local'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Local · 0T
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <textarea
            rows={3}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder='Describe edits: "trim first 2s, warm 35mm grade, bold yellow Bebas Neue captions, lofi music"'
            className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-none"
          />

          <button
            type="submit"
            disabled={isProcessing || !instruction.trim()}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {engineMode === 'local' ? <Cpu className="w-3.5 h-3.5" /> : <Wand2 className="w-3.5 h-3.5" />}
            {isProcessing
              ? 'Compiling Edit...'
              : engineMode === 'local'
                ? 'Apply Locally (0 Tokens)'
                : 'Apply Prompt Edit'}
          </button>
        </form>

        {/* Quick 1-click recipes */}
        <div className="mt-3 space-y-1.5">
          <span className="block text-[11px] text-slate-500">One-click edit presets</span>
          {QUICK_EDIT_PROMPTS.map((q, i) => (
            <button
              key={i}
              type="button"
              onClick={() => void onRunEditPrompt(q, engineMode === 'local')}
              className="w-full text-left px-2.5 py-1.5 rounded-md bg-[#0B0E14] border border-slate-800/90 text-[11px] text-slate-300 hover:border-amber-500/60 hover:text-amber-200 transition-colors truncate cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>

        {/* YouTube Reference Style Matcher */}
        <div className="mt-3.5 pt-3 border-t border-slate-800/80 space-y-2">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
            <Sparkles className="w-3 h-3" />
            Match YouTube Shorts Reference
          </span>
          <select
            value={refPreset}
            onChange={(e) => setRefPreset(e.target.value)}
            className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-200"
          >
            <option value="fast-hook-viral">Fast Viral Hook (1.15x · Bangers Karaoke)</option>
            <option value="cinematic-storyteller">Cinematic Storyteller (Warm · Serif · Lo-Fi)</option>
            <option value="noir-mystery">Noir Mystery (High Contrast · Typewriter)</option>
            <option value="cozy-vlog">Cozy Aesthetic Vlog (Vintage Film · Acoustic)</option>
          </select>
          <input
            type="text"
            value={refNotes}
            onChange={(e) => setRefNotes(e.target.value)}
            placeholder="Optional IG Reel URL or style notes..."
            className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={() => onMatchReferenceStyle(refPreset, refNotes)}
            className="w-full px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20 cursor-pointer"
          >
            Apply Reference Style (0 Tokens)
          </button>
        </div>

        {errorState && (
          <div className="mt-3 p-3 rounded-lg bg-red-950/40 border border-red-900/70 text-xs text-red-200 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p>{errorState.message}</p>
            </div>
            {errorState.canFallbackLocal && (
              <button
                type="button"
                onClick={() => {
                  onClearError();
                  onEngineModeChange('local');
                  if (instruction.trim()) {
                    void onRunEditPrompt(instruction, true);
                  }
                }}
                className="px-3 py-1.5 rounded-md bg-emerald-500 text-slate-950 font-semibold text-[11px] hover:bg-emerald-400 cursor-pointer"
              >
                Switch to 0-Token Local Parser
              </button>
            )}
          </div>
        )}
      </div>

      {/* Pro Trim & Speed Controls */}
      <div className="p-4 border-b border-slate-800/80 space-y-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <Scissors className="w-3.5 h-3.5 text-amber-400" />
          <span>Trim & Speed</span>
        </div>

        <div className="space-y-2">
          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1">
              <span>Trim In</span>
              <span className="font-mono-tabular text-slate-200">{project.trimStart.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0.5, project.trimEnd - 1)}
              step={0.1}
              value={project.trimStart}
              onChange={(e) =>
                onUpdateProject((prev) => ({ ...prev, trimStart: Number(e.target.value) }))
              }
              className="w-full accent-amber-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1">
              <span>Trim Out</span>
              <span className="font-mono-tabular text-slate-200">{project.trimEnd.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={Math.min(project.duration, project.trimStart + 1)}
              max={project.duration}
              step={0.1}
              value={project.trimEnd}
              onChange={(e) =>
                onUpdateProject((prev) => ({ ...prev, trimEnd: Number(e.target.value) }))
              }
              className="w-full accent-amber-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
          </div>
        </div>

        <div>
          <span className="block text-[11px] text-slate-400 mb-1.5">Playback Speed</span>
          <div className="grid grid-cols-6 gap-1">
            {SPEED_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => onUpdateProject((prev) => ({ ...prev, playbackRate: rate }))}
                className={`py-1.5 text-[11px] font-mono-tabular rounded border transition-colors cursor-pointer ${
                  project.playbackRate === rate
                    ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-semibold'
                    : 'bg-[#0B0E14] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Edit Log */}
      <div className="p-4">
        <span className="block text-xs font-semibold text-slate-300 mb-2">Applied Edits</span>
        <ul className="space-y-1.5 text-[11px] text-slate-400">
          {project.appliedCommands.map((cmd, idx) => (
            <li key={idx} className="leading-relaxed border-b border-slate-800/60 pb-1.5 last:border-0">
              {cmd}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
};
