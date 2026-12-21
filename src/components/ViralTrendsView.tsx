import React, { useState } from 'react';
import {
  TrendingUp,
  Sparkles,
  Cpu,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Film,
} from 'lucide-react';
import { CartoonStyle, McpConfig, ViralTrendReport } from '../types/studio';
import { generateLocalTrendReport } from '../engine/localBrain';
import { HINDI_CONTENT_CALENDAR_15 } from '../data/contentCalendar15';

interface ViralTrendsViewProps {
  mcpConfig: McpConfig;
  lastReport: ViralTrendReport | null;
  onSaveReport: (report: ViralTrendReport) => void;
  onSendBriefToWriter: (prompt: string, style: CartoonStyle) => void;
}

export const ViralTrendsView: React.FC<ViralTrendsViewProps> = ({
  mcpConfig,
  lastReport,
  onSaveReport,
  onSendBriefToWriter,
}) => {
  const [niche, setNiche] = useState('AI cartoon stories & late-night YouTube Shorts');
  const [referenceNotes, setReferenceNotes] = useState(
    'Paste viral YouTube Shorts titles, hooks, or pacing notes you liked (e.g. "3-sec mystery hook + karaoke yellow captions + 12s cliffhanger")'
  );
  const [engineMode, setEngineMode] = useState<'ai' | 'local'>('local');
  const [running, setRunning] = useState(false);
  const [mcpStatus, setMcpStatus] = useState<string>('');
  const [ytVideosCache, setYtVideosCache] = useState<unknown[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handlePullMcpInsights = async () => {
    if (!mcpConfig.serverUrl.trim()) {
      setMcpStatus('No YouTube MCP server configured yet — using your reference notes + local benchmarks.');
      return;
    }
    setRunning(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/youtube-mcp/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: mcpConfig.serverUrl,
          authToken: mcpConfig.authToken,
          toolName: 'list_channel_videos',
          payload: { channelHandle: mcpConfig.channelHandle, limit: 10 },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMcpStatus(`MCP analytics unavailable (${data.error || 'offline'}). Using local analysis.`);
      } else {
        const videos = Array.isArray(data.result?.videos)
          ? data.result.videos
          : Array.isArray(data.result)
            ? data.result
            : [data.result];
        setYtVideosCache(videos);
        setMcpStatus(`Pulled ${videos.length} recent videos from ${mcpConfig.channelHandle}.`);
      }
    } catch {
      setMcpStatus('Could not reach MCP server; continuing with local trend analysis.');
    } finally {
      setRunning(false);
    }
  };

  const handleRunWatcher = async () => {
    setErrorMsg(null);
    if (engineMode === 'local') {
      const report = generateLocalTrendReport(niche, referenceNotes, ytVideosCache);
      onSaveReport(report);
      return;
    }

    setRunning(true);
    try {
      const res = await fetch('/api/ai/analyze-trends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ niche, referenceNotes, ytVideos: ytVideosCache }),
      });
      const data = await res.json();
      if (!res.ok || !data.report) {
        // Auto-fallback to 0-token local trend watcher
        const fallback = generateLocalTrendReport(niche, referenceNotes, ytVideosCache);
        onSaveReport(fallback);
        setErrorMsg(`${data.error || 'AI limit reached'} — generated Management Report at 0 tokens locally.`);
        return;
      }
      onSaveReport({
        ...data.report,
        generatedAt: new Date().toLocaleTimeString(),
        source: ytVideosCache.length > 0 ? 'youtube-mcp' : 'reference-notes',
      });
    } catch {
      const fallback = generateLocalTrendReport(niche, referenceNotes, ytVideosCache);
      onSaveReport(fallback);
      setErrorMsg('AI server unreachable — generated Management Report locally at 0 tokens.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="pb-5 border-b border-slate-800/80 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs text-amber-400 font-medium mb-1">
              Viral Trend Watcher Agent · YouTube Management Intelligence
            </p>
            <h1 className="text-2xl md:text-3xl font-bold text-white tracking-tight">
              YouTube Viral Research &amp; Management Report
            </h1>
            <p className="text-sm text-slate-400 mt-1.5 max-w-2xl">
              Your AI research team watches your YouTube channel analytics and reference Shorts to extract winning hooks, pacing, and story briefs—then sends them directly to the Writer Agent.
            </p>
          </div>
          <div className="flex items-center p-0.5 bg-[#111622] border border-slate-800 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setEngineMode('ai')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                engineMode === 'ai' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Low-Token AI
            </button>
            <button
              type="button"
              onClick={() => setEngineMode('local')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                engineMode === 'local' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Local · 0 Tokens
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Inputs & MCP Pull */}
          <section className="lg:col-span-5 bg-[#111622] border border-slate-800/90 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-amber-400" />
              01. Feed Reference Shorts &amp; YouTube Analytics
            </h2>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Your Channel Niche / Target Audience</label>
              <input
                type="text"
                value={niche}
                onChange={(e) => setNiche(e.target.value)}
                className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                YouTube Reference Shorts / Competitor Hooks
              </label>
              <textarea
                rows={4}
                value={referenceNotes}
                onChange={(e) => setReferenceNotes(e.target.value)}
                className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500 resize-none"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handlePullMcpInsights()}
                disabled={running}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#0B0E14] text-xs font-medium text-slate-200 hover:border-amber-500 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                Pull IG MCP Reels
              </button>
              <button
                type="button"
                onClick={() => void handleRunWatcher()}
                disabled={running}
                className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 cursor-pointer"
              >
                {engineMode === 'local' ? <Cpu className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                {running ? 'Analyzing...' : 'Generate Management Report'}
              </button>
            </div>

            {mcpStatus && <p className="text-[11px] text-sky-300">{mcpStatus}</p>}
            {errorMsg && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </section>

          {/* Right: Management Report & Ready-to-Shoot Briefs */}
          <section className="lg:col-span-7 bg-[#111622] border border-slate-800/90 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                02. Management Report &amp; Viral Story Briefs
              </h2>
              {lastReport && (
                <span className="text-[11px] text-slate-400 font-mono-tabular">
                  Updated {lastReport.generatedAt} · {lastReport.source}
                </span>
              )}
            </div>

            {!lastReport ? (
              <div className="p-8 rounded-xl bg-[#0B0E14] border border-dashed border-slate-800 text-center text-xs text-slate-400">
                Click <strong className="text-slate-200">Generate Management Report</strong> to analyze winning hooks, optimal Reel duration, and get 3 ready-to-shoot story briefs.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-[#0B0E14] border border-slate-800 text-xs text-slate-200 leading-relaxed">
                  {lastReport.managementSummary}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-slate-800">
                    <div className="text-[10px] text-slate-400">Target Length</div>
                    <div className="font-semibold text-amber-300 mt-0.5">{lastReport.optimalDurationSec}s</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-slate-800">
                    <div className="text-[10px] text-slate-400">Top Style</div>
                    <div className="font-semibold text-slate-100 mt-0.5 truncate">{lastReport.recommendedStyle}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-slate-800">
                    <div className="text-[10px] text-slate-400">Top Font</div>
                    <div className="font-semibold text-slate-100 mt-0.5 truncate">{lastReport.recommendedFont}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-slate-800">
                    <div className="text-[10px] text-slate-400">Audio Vibe</div>
                    <div className="font-semibold text-emerald-300 mt-0.5 truncate">{lastReport.recommendedMusic}</div>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-300 mb-1.5">Winning Hook Patterns</h3>
                  <ul className="space-y-1 text-xs text-slate-300 list-disc list-inside">
                    {lastReport.winningHooks.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-300 mb-2">
                    Send Brief Directly to Writer Agent
                  </h3>
                  <div className="space-y-2">
                    {lastReport.suggestedBriefs.map((brief, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-[#0B0E14] border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                            <Film className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            {brief.title}
                          </div>
                          <p className="text-[11px] text-slate-300 mt-0.5">{brief.prompt}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5">{brief.reason}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSendBriefToWriter(brief.prompt, brief.style)}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Send className="w-3 h-3" /> Send to Writer
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* 15-Day Automated Hindi YouTube Shorts Content Calendar */}
        <section className="bg-[#111622] border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
            <div>
              <h2 className="text-sm font-semibold text-white">
                02. 15-Day Hindi YouTube Shorts Queue (Moral Lessons)
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Pre-planned standalone stories matched to your reference style and Hindi Edge TTS voices
              </p>
            </div>
            <span className="text-xs text-slate-400 font-mono tabular-nums shrink-0">
              15 scripts ready
            </span>
          </div>

          <div className="divide-y divide-slate-800/80">
            {HINDI_CONTENT_CALENDAR_15.map((item) => (
              <div
                key={item.day}
                className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-lg bg-[#0B0E14] border border-slate-800 flex items-center justify-center text-xs font-medium font-mono tabular-nums text-slate-200 shrink-0">
                    D{String(item.day).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-medium text-white truncate">
                      {item.title}
                    </div>
                    <p className="text-[11px] text-slate-300">{item.hookHindi}</p>
                    <p className="text-[11px] text-slate-400">
                      सीख: {item.lessonHindi} · <span className="font-mono tabular-nums">{item.bestTimeIst}</span> · {item.voice}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSendBriefToWriter(item.promptForAgent, item.style)}
                  className="px-3 py-2 rounded-lg border border-slate-700 text-xs font-medium text-slate-100 hover:border-amber-500 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Send to Writer
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
