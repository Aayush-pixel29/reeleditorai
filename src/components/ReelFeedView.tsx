import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, ArrowUpRight, Volume2, VolumeX, CopyPlus } from 'lucide-react';
import { StorySeries } from '../types/studio';
import { CARTOON_STYLE_META } from '../data/presets';
import { getPartTotalDuration, renderCartoonFrame } from '../engine/cartoonRenderer';
import { StudioAudioEngine } from '../engine/audioEngine';

interface ReelCardProps {
  series: StorySeries;
  onRemixInStudio: (seriesId: string, partIdx: number) => void;
  onDuplicateSeries: (seriesId: string, partIdx: number) => void;
}

const ReelCard: React.FC<ReelCardProps> = ({ series, onRemixInStudio, onDuplicateSeries }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<StudioAudioEngine | null>(null);
  const [partIdx, setPartIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const timeRef = useRef(0);

  useEffect(() => {
    audioRef.current = new StudioAudioEngine();
    return () => {
      audioRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (playing && !muted) {
      audioRef.current?.start(series.audioMix, false);
    } else {
      audioRef.current?.stop();
    }
  }, [playing, muted, series.audioMix]);

  const part = series.parts[partIdx] || series.parts[0];
  const duration = getPartTotalDuration(part);

  useEffect(() => {
    timeRef.current = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderCartoonFrame(ctx, 360, 640, part, series.style, 1.4, series.subtitleStyle, series.colorGrade);
  }, [part, series]);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      timeRef.current = (timeRef.current + dt) % Math.max(1, duration);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        renderCartoonFrame(
          ctx,
          360,
          640,
          part,
          series.style,
          timeRef.current,
          series.subtitleStyle,
          series.colorGrade
        );
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, part, series, duration]);

  return (
    <article className="bg-[#111622] border border-slate-800/90 rounded-xl overflow-hidden flex flex-col">
      {/* Live 9:16 Procedural Canvas */}
      <div className="relative aspect-[9/16] bg-[#07090E] overflow-hidden">
        <canvas ref={canvasRef} width={360} height={640} className="w-full h-full object-cover block" />
        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none" />

        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute preview audio' : 'Mute preview audio'}
            className="w-9 h-9 rounded-full bg-black/65 border border-white/15 text-white flex items-center justify-center hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
          </button>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause reel preview' : 'Play reel preview'}
            className="w-10 h-10 rounded-full bg-black/65 border border-white/15 text-white flex items-center justify-center hover:bg-amber-500 hover:text-slate-950 transition-colors cursor-pointer"
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
        </div>

        <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] text-amber-300 font-medium truncate">
              Part {part.partNumber} of {series.parts.length} · {CARTOON_STYLE_META[series.style].label}
            </p>
            <h3 className="text-base font-bold text-white truncate">{series.title}</h3>
          </div>
          <span className="text-[11px] font-mono-tabular text-slate-300 shrink-0">{duration}s</span>
        </div>
      </div>

      {/* Multi-Part Story Breakdown */}
      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-2.5">
          <p className="text-xs text-slate-300 leading-relaxed">{series.premise}</p>

          {/* Part selector tabs */}
          <div className="flex items-center gap-1 p-1 bg-[#0B0E14] border border-slate-800 rounded-lg">
            {series.parts.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPartIdx(idx);
                  setPlaying(true);
                }}
                className={`flex-1 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  partIdx === idx
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Part {p.partNumber}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-400 space-y-1">
            <p>
              <span className="text-slate-200 font-medium">Hook:</span> {part.hook}
            </p>
            <p>
              <span className="text-slate-200 font-medium">Cliffhanger:</span> {part.cliffhanger}
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400 font-mono-tabular">
            Code Rendered · {series.tokensUsed} tokens
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onDuplicateSeries(series.id, partIdx)}
              title="Duplicate as a fresh copy to remix without changing original"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-700 text-slate-300 hover:border-amber-500 hover:text-amber-300 transition-colors whitespace-nowrap cursor-pointer"
            >
              <CopyPlus className="w-3.5 h-3.5" /> Remix
            </button>
            <button
              type="button"
              onClick={() => onRemixInStudio(series.id, partIdx)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-white hover:bg-amber-500 hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
            >
              Edit <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};

interface ReelFeedViewProps {
  seriesList: StorySeries[];
  onRemixInStudio: (seriesId: string, partIdx: number) => void;
  onDuplicateSeries: (seriesId: string, partIdx: number) => void;
  onCreateNew: () => void;
}

export const ReelFeedView: React.FC<ReelFeedViewProps> = ({
  seriesList,
  onRemixInStudio,
  onDuplicateSeries,
  onCreateNew,
}) => {
  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-800/80">
          <div>
            <p className="text-xs text-amber-400 font-medium mb-1">
              Procedural Multi-Part Story Feed · 0 Video Generation Tokens
            </p>
            <h1 className="text-2xl md:text-3xl font-bold text-white tracking-tight">
              Interactive Animated Story Reels
            </h1>
            <p className="text-sm text-slate-400 mt-1.5 max-w-2xl">
              Preview multi-part cartoon stories generated entirely in local Canvas code. Inspect how Part 1 connects into Part 2 and Part 3, then load any episode into the editor to customize fonts, music, and export locally.
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateNew}
            className="px-4 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Create New Series
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mt-6">
          {seriesList.map((series) => (
            <ReelCard
              key={series.id}
              series={series}
              onRemixInStudio={onRemixInStudio}
              onDuplicateSeries={onDuplicateSeries}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
