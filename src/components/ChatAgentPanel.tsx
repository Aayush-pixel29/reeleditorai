import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownLeft,
  Film,
  Loader2,
  Palette,
  Paperclip,
  Scissors,
  X,
} from 'lucide-react';
import type {
  CaptionTheme,
  ChatMessageRecord,
  ClipCandidate,
  PodcastSourceFile,
  StyleProfile,
} from '../types/studio';

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

interface ChatAgentPanelProps {
  messages: ChatMessageRecord[];
  busy: boolean;
  isStaticHost: boolean;
  selectedPodcast: PodcastSourceFile | null;
  podcasts: PodcastSourceFile[];
  activeTheme: CaptionTheme;
  activeStyleProfile: StyleProfile | null;
  uploadingPodcast: boolean;
  analyzingStyle: boolean;
  onSend: (text: string) => void;
  onPickClip: (candidate: ClipCandidate) => void;
  onRenderClip: (candidate: ClipCandidate) => void;
  onSelectPodcast: (filename: string) => void;
  onDeletePodcast: (filename: string) => void;
  onUploadPodcast: (file: File) => void;
  onUploadStyleRef: (file: File) => void;
  onClearStyleProfile: () => void;
}

const STARTERS = [
  'Find the best viral clip and render it in editorial contrast style',
  'Cut clip 1 at 35s with 2-speaker split framing',
  'Render the top clip with Hindi Devanagari captions',
];

export function ChatAgentPanel({
  messages,
  busy,
  isStaticHost,
  selectedPodcast,
  podcasts,
  activeTheme,
  activeStyleProfile,
  uploadingPodcast,
  analyzingStyle,
  onSend,
  onPickClip,
  onRenderClip,
  onSelectPodcast,
  onDeletePodcast,
  onUploadPodcast,
  onUploadStyleRef,
  onClearStyleProfile,
}: ChatAgentPanelProps) {
  const [draft, setDraft] = useState('');
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const podcastInputRef = useRef<HTMLInputElement | null>(null);
  const styleInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [messages.length]);

  const visibleMessages = messages.length > 40 ? messages.slice(-40) : messages;

  const submit = () => {
    const clean = draft.trim();
    if (!clean || busy || isStaticHost) return;
    onSend(clean);
    setDraft('');
  };

  return (
    <section className="flex flex-col min-h-0 h-full bg-[#0f0f10] border-b lg:border-b-0 lg:border-r border-white/[0.08]">
      {/* Scrollable OpenFilm-style Conversation Thread */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto gap-5 py-10">
            <div className="space-y-1.5">
              <h1 className="text-lg font-medium tracking-tight text-[#ededed]">
                Paste a podcast link or drop a clip
              </h1>
              <p className="text-xs text-[#85858b] leading-relaxed">
                Attach an optional reference video to match its editing style. CutCraft scouts, cuts 9:16, captions, and checks QA in one turn.
              </p>
            </div>
            <div className="w-full space-y-2">
              {STARTERS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={busy || isStaticHost}
                  onClick={() => onSend(prompt)}
                  className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#19191b] border border-white/[0.07] hover:border-white/[0.18] text-xs text-[#a1a1a6] hover:text-[#ededed] transition-colors cursor-pointer disabled:opacity-40"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const isUser = msg.role === 'user';
            const stepsOpen = expandedSteps[msg.id] ?? true;

            return (
              <div key={msg.id} className={`space-y-2.5 ${isUser ? 'flex flex-col items-end' : ''}`}>
                <div
                  className={
                    isUser
                      ? 'max-w-[88%] rounded-2xl rounded-tr-sm bg-[#232325] border border-white/[0.08] px-3.5 py-2.5 text-xs text-[#ededed] leading-relaxed whitespace-pre-wrap'
                      : 'text-xs text-[#ededed] leading-relaxed whitespace-pre-wrap'
                  }
                >
                  {msg.text}
                </div>

                {/* Inline Collapsible Agent Activity Rows (OpenFilm AgentActivityRow style) */}
                {!isUser && msg.steps && msg.steps.length > 0 && (
                  <div className="rounded-xl bg-[#19191b] border border-white/[0.07] overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSteps((prev) => ({ ...prev, [msg.id]: !stepsOpen }))
                      }
                      className="w-full px-3 py-2 flex items-center justify-between text-[11px] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {stepsOpen ? (
                          <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                        {msg.steps.length} {msg.steps.length === 1 ? 'step' : 'steps'} completed
                      </span>
                      <span className="font-mono-tabular text-[#4cc38a]">done</span>
                    </button>
                    {stepsOpen && (
                      <div className="border-t border-white/[0.06] divide-y divide-white/[0.04]">
                        {msg.steps.map((s, idx) => (
                          <div
                            key={`${msg.id}-step-${idx}`}
                            className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="inline-flex items-center gap-1.5 text-[#ededed]">
                              <Check className="w-3 h-3 text-[#4cc38a]" strokeWidth={1.8} />
                              {s.label}
                            </span>
                            <span className="font-mono-tabular text-[#85858b] truncate">
                              {s.detail}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Clickable Viral Clip Choice Cards (OpenFilm TurnQuestionCard style) */}
                {!isUser && msg.candidates && msg.candidates.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {msg.candidates.map((cand) => (
                      <div
                        key={cand.id}
                        onClick={() => onPickClip(cand)}
                        className="p-2.5 rounded-xl bg-[#19191b] border border-white/[0.07] hover:border-amber-500/50 transition-colors cursor-pointer flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 text-[11px] font-mono-tabular">
                            <span className="text-amber-400">
                              #{cand.rank} · {fmtTime(cand.startSec)}–{fmtTime(cand.endSec)}
                            </span>
                            <span className="text-[#85858b]">
                              {cand.recommendedLayout} · score {cand.viralScore}
                            </span>
                          </div>
                          <div className="text-xs font-medium text-[#ededed] leading-snug">
                            {cand.title}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busy || isStaticHost}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRenderClip(cand);
                          }}
                          className="shrink-0 h-7 px-2.5 rounded-lg bg-[#232325] border border-white/[0.1] hover:border-white/[0.25] text-[11px] font-medium text-[#ededed] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <Scissors className="w-3 h-3" strokeWidth={1.5} />
                          Cut
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}

        {busy && (
          <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#19191b] border border-white/[0.08] text-xs text-[#a1a1a6]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" strokeWidth={1.5} />
            Working on your clip...
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Bottom OpenFilm-Style Unified Composer */}
      <div className="p-4 border-t border-white/[0.08] bg-[#0f0f10]">
        <div className="rounded-2xl bg-[#19191b] border border-white/[0.1] focus-within:border-white/[0.24] transition-colors p-3 space-y-2.5">
          {/* Active Attachment Pills */}
          {(selectedPodcast || activeStyleProfile || activeTheme) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {podcasts.length > 0 && selectedPodcast && (
                <div className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md bg-[#232325] border border-white/[0.08] text-[11px] text-[#ededed] max-w-full">
                  <Film className="w-3 h-3 text-amber-400 shrink-0" strokeWidth={1.5} />
                  <select
                    value={selectedPodcast.filename}
                    onChange={(e) => onSelectPodcast(e.target.value)}
                    aria-label="Active podcast"
                    className="bg-transparent text-[11px] text-[#ededed] focus:outline-none max-w-[200px] truncate cursor-pointer"
                  >
                    {podcasts.map((p) => (
                      <option key={p.filename} value={p.filename} className="bg-[#19191b]">
                        {(p.displayTitle || p.filename).slice(0, 40)} ({fmtTime(p.durationSec)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onDeletePodcast(selectedPodcast.filename)}
                    title="Remove this podcast from raw-video/"
                    aria-label="Delete podcast"
                    className="text-[#85858b] hover:text-[#e5484d] cursor-pointer ml-0.5"
                  >
                    <X className="w-3 h-3" strokeWidth={1.6} />
                  </button>
                </div>
              )}

              <div className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md bg-[#232325] border border-white/[0.08] text-[11px] text-[#a1a1a6]">
                <Palette className="w-3 h-3 text-[#a1a1a6]" strokeWidth={1.5} />
                <span>{activeStyleProfile ? activeStyleProfile.name : activeTheme}</span>
                {activeStyleProfile && (
                  <button
                    type="button"
                    onClick={onClearStyleProfile}
                    aria-label="Remove style reference"
                    className="text-[#85858b] hover:text-[#ededed] cursor-pointer"
                  >
                    <X className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Prompt Textarea */}
          <textarea
            rows={2}
            value={draft}
            disabled={busy || isStaticHost}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Paste a YouTube podcast URL or tell CutCraft how to edit..."
            className="w-full bg-transparent text-xs text-[#ededed] placeholder:text-[#85858b] resize-none focus:outline-none leading-relaxed"
          />

          {/* Composer Toolbar */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
            <div className="flex items-center gap-1.5">
              <input
                ref={podcastInputRef}
                type="file"
                accept="video/*,audio/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadPodcast(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={uploadingPodcast || isStaticHost}
                onClick={() => podcastInputRef.current?.click()}
                className="h-7 px-2.5 rounded-lg bg-[#232325] hover:bg-[#2b2b2e] border border-white/[0.07] text-[11px] text-[#a1a1a6] hover:text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                {uploadingPodcast ? (
                  <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Paperclip className="w-3 h-3" strokeWidth={1.5} />
                )}
                Podcast
              </button>

              <input
                ref={styleInputRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadStyleRef(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={analyzingStyle || isStaticHost}
                onClick={() => styleInputRef.current?.click()}
                className="h-7 px-2.5 rounded-lg bg-[#232325] hover:bg-[#2b2b2e] border border-white/[0.07] text-[11px] text-[#a1a1a6] hover:text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                {analyzingStyle ? (
                  <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Palette className="w-3 h-3" strokeWidth={1.5} />
                )}
                Style ref
              </button>
            </div>

            <button
              type="button"
              disabled={!draft.trim() || busy || isStaticHost}
              onClick={submit}
              aria-label="Send message"
              className="h-7 px-3 rounded-lg bg-[#ededed] text-[#141415] hover:bg-white disabled:opacity-35 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              Send
              <CornerDownLeft className="w-3 h-3" strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
