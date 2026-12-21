import React, { useEffect, useState } from 'react';
import { Sparkles, Cpu, Plus, Layers, AlertTriangle, Check } from 'lucide-react';
import { CartoonStyle, StorySeries } from '../types/studio';
import { CARTOON_STYLE_META } from '../data/presets';

interface StoryDirectorPanelProps {
  seriesList: StorySeries[];
  activeSeries: StorySeries;
  activePartIndex: number;
  engineMode: 'ai' | 'local';
  onEngineModeChange: (mode: 'ai' | 'local') => void;
  onSelectSeries: (seriesId: string) => void;
  onSelectPart: (index: number) => void;
  onGenerateSeries: (prompt: string, partsCount: number, style: CartoonStyle, forceLocal?: boolean) => Promise<void>;
  onAddNextPart: (twist?: string) => void;
  isGenerating: boolean;
  errorState: { message: string; canFallbackLocal: boolean } | null;
  onClearError: () => void;
}

const STARTER_PROMPTS = [
  {
    label: 'Tokyo Rain Robot',
    prompt: 'A stray delivery robot finds a glowing vinyl record in Tokyo rain',
  },
  {
    label: '2076 Metro Letter',
    prompt: 'A midnight metro detective opens a letter dated 50 years ahead',
  },
  {
    label: 'Stoic Lantern Fox',
    prompt: 'A quiet lantern fox teaches 3 tiny lessons about patience',
  },
];

export const StoryDirectorPanel: React.FC<StoryDirectorPanelProps> = ({
  seriesList,
  activeSeries,
  activePartIndex,
  engineMode,
  onEngineModeChange,
  onSelectSeries,
  onSelectPart,
  onGenerateSeries,
  onAddNextPart,
  isGenerating,
  errorState,
  onClearError,
}) => {
  const [prompt, setPrompt] = useState(activeSeries.premise);
  const [partsCount, setPartsCount] = useState(1);
  const [style, setStyle] = useState<CartoonStyle>(activeSeries.style);
  const [nextPartTwist, setNextPartTwist] = useState('');

  useEffect(() => {
    setPrompt(activeSeries.premise);
    setStyle(activeSeries.style);
  }, [activeSeries.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;
    await onGenerateSeries(prompt, partsCount, style, engineMode === 'local');
  };

  return (
    <aside className="w-full lg:w-[320px] xl:w-[340px] shrink-0 border-r border-white/[0.07] bg-[#111318] flex flex-col h-full overflow-y-auto">
      <div className="p-4 border-b border-white/[0.06]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-medium text-zinc-100 whitespace-nowrap">Story Generator</h2>
          <div className="flex items-center p-0.5 bg-[#0c0d10] border border-white/[0.07] rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => onEngineModeChange('ai')}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                engineMode === 'ai'
                  ? 'bg-white/[0.12] text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              AI
            </button>
            <button
              type="button"
              onClick={() => onEngineModeChange('local')}
              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                engineMode === 'local'
                  ? 'bg-white/[0.12] text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Local (0t)
            </button>
          </div>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed mb-3">
          Visuals render locally. Use AI for compact Hindi or English scripts, or Local for zero tokens.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="story-prompt" className="block text-xs font-medium text-slate-300 mb-1.5">
              Story Idea or Theme
            </label>
            <textarea
              id="story-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. A stray robot discovers a secret rooftop radio station..."
              className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-none"
            />
          </div>

          {/* Quick starter ideas */}
          <div className="flex flex-wrap gap-1.5">
            {STARTER_PROMPTS.map((idea) => (
              <button
                key={idea.label}
                type="button"
                onClick={() => setPrompt(idea.prompt)}
                className="px-2 py-1 rounded-md bg-[#0B0E14] border border-slate-800 text-[11px] text-slate-300 hover:border-amber-500/60 hover:text-amber-300 transition-colors cursor-pointer"
              >
                {idea.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="parts-select" className="block text-xs font-medium text-slate-300 mb-1">
                Series Parts
              </label>
              <select
                id="parts-select"
                value={partsCount}
                onChange={(e) => setPartsCount(Number(e.target.value))}
                className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              >
                <option value={1}>1 Full Video / Short (No Parts)</option>
                <option value={2}>2 Parts (24s)</option>
                <option value={3}>3 Parts (36s)</option>
                <option value={4}>4 Parts (48s)</option>
                <option value={5}>5 Parts (60s)</option>
              </select>
            </div>
            <div>
              <label htmlFor="style-select" className="block text-xs font-medium text-slate-300 mb-1">
                Cartoon Style
              </label>
              <select
                id="style-select"
                value={style}
                onChange={(e) => setStyle(e.target.value as CartoonStyle)}
                className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              >
                {(Object.keys(CARTOON_STYLE_META) as CartoonStyle[]).map((key) => (
                  <option key={key} value={key}>
                    {CARTOON_STYLE_META[key].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={isGenerating || !prompt.trim()}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isGenerating
              ? 'Generating script...'
              : engineMode === 'local'
                ? `Build ${partsCount === 1 ? 'Full Short' : `${partsCount}-Part Series`} (0t)`
                : `Generate ${partsCount === 1 ? 'Full Short' : `${partsCount}-Part Series`}`}
          </button>
        </form>

        {errorState && (
          <div className="mt-3 p-3 rounded-lg bg-red-950/40 border border-red-900/70 text-xs text-red-200 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{errorState.message}</p>
            </div>
            {errorState.canFallbackLocal && (
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClearError();
                    onEngineModeChange('local');
                    void onGenerateSeries(prompt, partsCount, style, true);
                  }}
                  className="px-3 py-1.5 rounded-md bg-emerald-500 text-slate-950 font-semibold text-[11px] hover:bg-emerald-400 transition-colors cursor-pointer"
                >
                  Run 0-Token Local Generator Now
                </button>
                <button
                  type="button"
                  onClick={onClearError}
                  className="px-2 py-1.5 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Multi-Part Episode Arc */}
      <div className="p-4 border-b border-slate-800/80">
        <div className="flex items-center justify-between mb-2.5">
          <div>
            <h3 className="text-xs font-semibold text-slate-200">{activeSeries.title}</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {activeSeries.characterName} · {activeSeries.parts.length} Parts ·{' '}
              <span className="font-mono-tabular">{activeSeries.tokensUsed} tokens</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onAddNextPart(nextPartTwist.trim() || undefined);
              setNextPartTwist('');
            }}
            title="Append a continuation part locally (0 tokens)"
            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-700 text-slate-200 hover:border-amber-500 hover:text-amber-300 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Add Part
          </button>
        </div>

        <input
          type="text"
          value={nextPartTwist}
          onChange={(e) => setNextPartTwist(e.target.value)}
          placeholder="Optional twist for next part (e.g. a rival appears)..."
          className="w-full mb-2.5 rounded-lg bg-[#0B0E14] border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
        />

        <div className="space-y-1.5">
          {activeSeries.parts.map((part, idx) => {
            const selected = idx === activePartIndex;
            return (
              <button
                key={part.id}
                type="button"
                onClick={() => onSelectPart(idx)}
                className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                  selected
                    ? 'bg-amber-500/12 border-amber-500/80 text-slate-100'
                    : 'bg-[#0B0E14] border-slate-800/90 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="truncate">
                    Part {part.partNumber}: {part.title}
                  </span>
                  <span className="text-[11px] font-mono-tabular text-slate-400 shrink-0">
                    {part.scenes.reduce((s, c) => s + c.duration, 0)}s
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 line-clamp-1">{part.hook}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Saved Series Switcher */}
      <div className="p-4">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-2">
          <Layers className="w-3.5 h-3.5 text-slate-400" />
          <span>Local Series Library ({seriesList.length})</span>
        </div>
        <div className="space-y-1">
          {seriesList.map((s) => {
            const isCurrent = s.id === activeSeries.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSeries(s.id)}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-xs transition-colors cursor-pointer ${
                  isCurrent
                    ? 'bg-slate-800/80 text-white font-medium'
                    : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                }`}
              >
                <span className="truncate">{s.title}</span>
                <span className="flex items-center gap-1.5 text-[11px] font-mono-tabular text-slate-500 shrink-0 ml-2">
                  {s.parts.length}p
                  {isCurrent && <Check className="w-3 h-3 text-amber-400" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
};
