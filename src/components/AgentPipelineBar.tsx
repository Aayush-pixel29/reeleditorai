import React, { useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Sparkles,
  Wrench,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { AgentRunStep, ReelReviewReport, StoryPart } from '../types/studio';

interface AgentPipelineBarProps {
  steps: AgentRunStep[];
  review: ReelReviewReport | null;
  isReviewing: boolean;
  activePart: StoryPart;
  onRunReview: () => void;
  onApplyFixes: () => void;
  onUpdatePartMeta: (patch: { caption?: string; hashtags?: string[] }) => void;
}

export const AgentPipelineBar: React.FC<AgentPipelineBarProps> = ({
  steps,
  review,
  isReviewing,
  activePart,
  onRunReview,
  onApplyFixes,
  onUpdatePartMeta,
}) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="border-b border-white/[0.06] bg-[#111318] px-4 py-2 shrink-0">
      {/* Compact Multi-Agent Status Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
            <Bot className="w-3.5 h-3.5 text-zinc-400" />
            Pipeline
          </span>
          {steps.map((step, idx) => (
            <React.Fragment key={step.agentId}>
              <div
                title={step.summary}
                className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] ${
                  step.status === 'running'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : step.status === 'done'
                      ? 'bg-white/[0.03] border-white/[0.08] text-zinc-200'
                      : step.status === 'error'
                        ? 'bg-red-500/10 border-red-500/30 text-red-200'
                        : 'bg-transparent border-white/[0.06] text-zinc-500'
                }`}
              >
                {step.status === 'running' ? (
                  <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
                ) : step.status === 'done' ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-400/90" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-zinc-600" />
                )}
                <span>{step.agentName}</span>
                {step.tokensUsed === 0 && step.status === 'done' && (
                  <span className="text-[10px] text-zinc-500 font-mono tabular-nums">0t</span>
                )}
              </div>
              {idx < steps.length - 1 && <span className="text-zinc-600 text-xs">·</span>}
            </React.Fragment>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {review && (
            <span className="text-[11px] font-mono tabular-nums text-zinc-300">
              Fit {review.overallScore}/100
            </span>
          )}
          <button
            type="button"
            onClick={onRunReview}
            disabled={isReviewing}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-3 h-3 text-zinc-400" />
            {isReviewing ? 'Reviewing...' : 'Run YT Review'}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="flex items-center gap-1 px-2 py-1 rounded-md border border-white/[0.07] bg-transparent text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            Description &amp; Audit
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Expandable Reviewer Audit + User Caption & Hashtag Approval */}
      {expanded && (
        <div className="mt-3 pt-3 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {/* IG Content Reviewer Scorecard */}
          <div className="p-3 rounded-xl bg-[#0B0E14] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
                YouTube Content Reviewer Agent
              </span>
              {review && review.fixes.length > 0 && (
                <button
                  type="button"
                  onClick={onApplyFixes}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-amber-500 text-slate-950 font-semibold text-[11px] hover:bg-amber-400 cursor-pointer"
                >
                  <Wrench className="w-3 h-3" /> Auto-Fix
                </button>
              )}
            </div>

            {review ? (
              <>
                <p className="text-[11px] text-slate-300">{review.verdict}</p>
                <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono-tabular">
                  <div className="p-1.5 rounded bg-[#131822] text-center">
                    <div className="text-slate-400">Hook</div>
                    <div className="text-amber-300 font-bold">{review.hookScore}/10</div>
                  </div>
                  <div className="p-1.5 rounded bg-[#131822] text-center">
                    <div className="text-slate-400">Pacing</div>
                    <div className="text-emerald-300 font-bold">{review.pacingScore}/10</div>
                  </div>
                  <div className="p-1.5 rounded bg-[#131822] text-center">
                    <div className="text-slate-400">SafeZone</div>
                    <div className="text-sky-300 font-bold">{review.safeZoneScore}/10</div>
                  </div>
                  <div className="p-1.5 rounded bg-[#131822] text-center">
                    <div className="text-slate-400">SEO</div>
                    <div className="text-violet-300 font-bold">{review.seoScore}/10</div>
                  </div>
                </div>
                {review.fixes.length > 0 && (
                  <ul className="space-y-0.5 text-[11px] text-amber-200/90 list-disc list-inside">
                    {review.fixes.map((fix, i) => (
                      <li key={i}>{fix}</li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="text-[11px] text-slate-400">
                Click &ldquo;Run YT Review&rdquo; to audit this part&apos;s hook, pacing, and YouTube Shorts safe-zone compliance.
              </p>
            )}
          </div>

          {/* Creator Final Description & Tags Approval */}
          <div className="p-3 rounded-xl bg-[#0B0E14] border border-slate-800 space-y-2">
            <span className="font-semibold text-slate-200 block">
              Your Final Description &amp; Tags (Part {activePart.partNumber})
            </span>
            <textarea
              rows={2}
              value={activePart.caption}
              onChange={(e) => onUpdatePartMeta({ caption: e.target.value })}
              className="w-full rounded-lg bg-[#10141D] border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-100 focus:outline-none focus:border-amber-500 resize-none"
            />
            <input
              type="text"
              value={activePart.hashtags.join(' ')}
              onChange={(e) =>
                onUpdatePartMeta({
                  hashtags: e.target.value
                    .split(/\s+/)
                    .filter(Boolean)
                    .map((t) => (t.startsWith('#') ? t : `#${t}`)),
                })
              }
              placeholder="#CartoonReels #AnimatedStory #Part1"
              className="w-full rounded-lg bg-[#10141D] border border-slate-800 px-2.5 py-1.5 text-[11px] text-amber-300 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>
      )}
    </div>
  );
};
