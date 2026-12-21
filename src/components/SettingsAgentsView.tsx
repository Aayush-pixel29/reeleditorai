import React, { useState } from 'react';
import { Bot, HardDrive, RotateCcw, Terminal, Copy, Check } from 'lucide-react';
import { AgentProfile, AgentProviderMode, McpConfig, StorageConfig } from '../types/studio';

interface SettingsAgentsViewProps {
  agents: AgentProfile[];
  onUpdateAgent: (id: AgentProfile['id'], patch: Partial<AgentProfile>) => void;
  onResetAgents: () => void;
  storageConfig: StorageConfig;
  onUpdateStorage: (patch: Partial<StorageConfig>) => void;
  mcpConfig: McpConfig;
  onUpdateMcpConfig: (patch: Partial<McpConfig>) => void;
}

export const SettingsAgentsView: React.FC<SettingsAgentsViewProps> = ({
  agents,
  onUpdateAgent,
  onResetAgents,
  storageConfig,
  onUpdateStorage,
  mcpConfig,
  onUpdateMcpConfig,
}) => {
  const [copiedCmd, setCopiedCmd] = useState(false);

  const tunnelCmd = 'cloudflared tunnel --url http://127.0.0.1:3000';

  const handleCopyTunnel = async () => {
    try {
      await navigator.clipboard.writeText(tunnelCmd);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header */}
        <div className="pb-5 border-b border-slate-800/80 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs text-amber-400 font-medium mb-1">
              Multi-Agent Orchestration · Zero-Card Storage &amp; Skills
            </p>
            <h1 className="text-2xl md:text-3xl font-bold text-white tracking-tight">
              AI Agent Team &amp; Platform Settings
            </h1>
            <p className="text-sm text-slate-400 mt-1.5 max-w-2xl">
              Customize your 5-agent crew (prompts, skills, and Gemini / Ollama / 0-Token Local routing) and configure free no-credit-card video hosting for YouTube Shorts.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetAgents}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 text-xs font-medium text-slate-200 hover:border-amber-500 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Default Agents
          </button>
        </div>

        {/* Section 1: Agent Team Manager */}
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Bot className="w-4 h-4 text-amber-400" />
            01. AI Agent Team &amp; Skills
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {agents.map((agent) => (
              <div
                key={agent.id}
                className="p-4 rounded-xl bg-[#111622] border border-slate-800/90 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{agent.name}</div>
                    <div className="text-[11px] text-amber-300">{agent.roleTitle}</div>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agent.enabled}
                      onChange={(e) => onUpdateAgent(agent.id, { enabled: e.target.checked })}
                      className="accent-amber-500"
                    />
                    Active
                  </label>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed">{agent.description}</p>

                <div className="flex flex-wrap gap-1.5">
                  {agent.skills.map((skill) => (
                    <span
                      key={skill}
                      className="px-2 py-0.5 rounded bg-[#0B0E14] border border-slate-800 text-[10px] font-mono-tabular text-slate-300"
                    >
                      {skill}
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2 items-center">
                  <span className="text-[11px] text-slate-400">Engine Route</span>
                  <select
                    value={agent.provider}
                    onChange={(e) =>
                      onUpdateAgent(agent.id, { provider: e.target.value as AgentProviderMode })
                    }
                    className="col-span-2 rounded-lg bg-[#0B0E14] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="auto">Auto (AI → 0-Token Fallback)</option>
                    <option value="gemini">Gemini Free Tier</option>
                    <option value="ollama">Local Ollama (0 API Cost)</option>
                    <option value="local">Local Rule Engine (0 Tokens)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Role Instruction / Prompt</label>
                  <textarea
                    rows={2}
                    value={agent.systemPrompt}
                    onChange={(e) => onUpdateAgent(agent.id, { systemPrompt: e.target.value })}
                    className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-200 focus:outline-none focus:border-amber-500 resize-none"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Section 2: No-Credit-Card Video Hosting */}
        <section className="bg-[#111622] border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-emerald-400" />
              02. Free No-Card Video Hosting (Replaces Cloudflare R2)
            </h2>
            <span className="text-[11px] text-emerald-300 font-mono-tabular">No International Card Needed</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  id: 'local-tunnel',
                  title: 'Local Disk + Quick Tunnel',
                  desc: 'Saves MP4 to ./exports/ on your PC. Expose via free cloudflared quick tunnel (no account/card).',
                },
                {
                  id: 'supabase',
                  title: 'Supabase Storage (1GB Free)',
                  desc: 'Free cloud bucket with public HTTPS URLs. No credit card required.',
                },
                {
                  id: 'manual',
                  title: 'Manual / Cloudinary / file.io',
                  desc: 'Export MP4 to your computer and paste any public HTTPS link into YouTube MCP.',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateStorage({ mode: opt.id })}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  storageConfig.mode === opt.id
                    ? 'bg-amber-500/12 border-amber-500 text-amber-100'
                    : 'bg-[#0B0E14] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{opt.title}</div>
                <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{opt.desc}</p>
              </button>
            ))}
          </div>

          {storageConfig.mode === 'local-tunnel' && (
            <div className="p-4 rounded-xl bg-[#0B0E14] border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 text-amber-400" />
                  Run this free command (no account or card) to get a public HTTPS URL for your local exports:
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyTunnel()}
                  className="flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 text-[11px] text-slate-200 hover:border-amber-500 cursor-pointer"
                >
                  {copiedCmd ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedCmd ? 'Copied' : 'Copy Command'}
                </button>
              </div>
              <pre className="p-2.5 rounded bg-[#10141D] border border-slate-800 text-[11px] font-mono-tabular text-emerald-300 overflow-x-auto">
                {tunnelCmd}
              </pre>
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Your Active Tunnel HTTPS URL (paste the <code className="text-amber-300">https://...trycloudflare.com</code> link)
                </label>
                <input
                  type="url"
                  value={storageConfig.tunnelBaseUrl}
                  onChange={(e) => onUpdateStorage({ tunnelBaseUrl: e.target.value })}
                  placeholder="https://example-words.trycloudflare.com"
                  className="w-full rounded-lg bg-[#10141D] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
          )}

          {storageConfig.mode === 'supabase' && (
            <div className="p-4 rounded-xl bg-[#0B0E14] border border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Supabase Project URL</label>
                <input
                  type="url"
                  value={storageConfig.supabaseUrl}
                  onChange={(e) => onUpdateStorage({ supabaseUrl: e.target.value })}
                  placeholder="https://xyz.supabase.co"
                  className="w-full rounded-lg bg-[#10141D] border border-slate-800 px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Public Bucket Name</label>
                <input
                  type="text"
                  value={storageConfig.supabaseBucket}
                  onChange={(e) => onUpdateStorage({ supabaseBucket: e.target.value })}
                  placeholder="reels"
                  className="w-full rounded-lg bg-[#10141D] border border-slate-800 px-3 py-2 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Anon Key</label>
                <input
                  type="password"
                  value={storageConfig.supabaseAnonKey}
                  onChange={(e) => onUpdateStorage({ supabaseAnonKey: e.target.value })}
                  placeholder="eyJ..."
                  className="w-full rounded-lg bg-[#10141D] border border-slate-800 px-3 py-2 text-xs text-slate-100"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
            <div>
              <label className="block text-xs text-slate-300 mb-1">YouTube MCP Endpoint URL</label>
              <input
                type="url"
                value={mcpConfig.serverUrl}
                onChange={(e) => onUpdateMcpConfig({ serverUrl: e.target.value })}
                placeholder="http://localhost:3100/mcp"
                className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">YouTube Channel Handle</label>
              <input
                type="text"
                value={mcpConfig.channelHandle}
                onChange={(e) => onUpdateMcpConfig({ channelHandle: e.target.value })}
                placeholder="@youryoutubechannel"
                className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100"
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
