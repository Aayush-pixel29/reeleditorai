import React, { useEffect, useState } from 'react';
import { ExternalLink, Lock, RefreshCw, Trash2, X, Youtube } from 'lucide-react';

interface ChannelVideo {
  videoId: string;
  title: string;
  privacyStatus: string;
  thumbnail: string;
  url: string;
}

interface ChannelDrawerProps {
  open: boolean;
  onClose: () => void;
  oauth: {
    configured: boolean;
    connected: boolean;
    channel: { id: string; title: string; customUrl?: string } | null;
  };
  isStaticHost: boolean;
  onRefreshOAuth: () => void;
}

export const ChannelDrawer: React.FC<ChannelDrawerProps> = ({
  open,
  onClose,
  oauth,
  isStaticHost,
  onRefreshOAuth,
}) => {
  const [videos, setVideos] = useState<ChannelVideo[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');

  const loadVideos = async () => {
    if (!oauth.connected || isStaticHost) return;
    setLoading(true);
    setNotice('');
    try {
      const res = await fetch('/api/youtube/videos');
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.videos)) {
        setVideos(data.videos);
      } else {
        setNotice(data.error || 'Could not load channel videos');
      }
    } catch {
      setNotice('Failed to reach local YouTube API');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && oauth.connected) {
      void loadVideos();
    }
  }, [open, oauth.connected]);

  if (!open) return null;

  const handleMakePrivate = async (videoId: string) => {
    await fetch(`/api/youtube/videos/${videoId}/privacy`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ privacyStatus: 'private' }),
    });
    void loadVideos();
  };

  const handleMakeAllPrivate = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/youtube/videos/make-all-private', { method: 'POST' });
      const data = await res.json();
      setNotice(`Updated ${data.updatedCount || 0} videos to private`);
      await loadVideos();
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (videoId: string) => {
    await fetch(`/api/youtube/videos/${videoId}`, { method: 'DELETE' });
    setVideos((prev) => prev.filter((v) => v.videoId !== videoId));
  };

  const handleDisconnect = async () => {
    await fetch('/api/youtube/oauth/disconnect', { method: 'POST' });
    setVideos([]);
    onRefreshOAuth();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70">
      <div className="w-full max-w-md h-full bg-[#141415] border-l border-white/[0.08] flex flex-col">
        <div className="h-14 px-5 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Youtube className="w-4 h-4 text-[#85858b]" strokeWidth={1.5} />
            <span className="text-sm font-medium text-[#ededed]">YouTube channel</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#85858b] hover:text-[#ededed] hover:bg-[#232325] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {isStaticHost && (
            <div className="p-3.5 rounded-xl bg-[#19191b] border border-white/[0.08] text-xs text-[#a1a1a6] space-y-2">
              <div className="text-[#ededed] font-medium">Static preview host</div>
              <p>
                Open <code className="font-mono-tabular text-[#ededed]">http://127.0.0.1:3000</code> on your PC to sign in with Google, manage channel privacy, and upload Shorts.
              </p>
            </div>
          )}

          <div className="p-4 rounded-xl bg-[#19191b] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#a1a1a6]">Account status</span>
              <span className="inline-flex items-center gap-1.5 text-xs text-[#ededed]">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    oauth.connected ? 'bg-[#4cc38a]' : 'bg-[#85858b]'
                  }`}
                />
                {oauth.connected ? oauth.channel?.title || 'Connected' : 'Not signed in'}
              </span>
            </div>

            {oauth.channel?.customUrl && (
              <div className="text-xs font-mono-tabular text-[#85858b]">
                {oauth.channel.customUrl} · {oauth.channel.id}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isStaticHost || !oauth.configured}
                onClick={() =>
                  window.open('/api/youtube/oauth/start', '_blank', 'width=540,height=680')
                }
                className="h-9 px-3.5 rounded-lg bg-[#ededed] text-[#141415] text-xs font-medium hover:bg-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                {oauth.connected ? 'Switch account' : 'Connect Google account'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onRefreshOAuth();
                  void loadVideos();
                }}
                className="h-9 px-3 rounded-lg bg-[#232325] border border-white/[0.08] text-xs text-[#ededed] hover:border-white/[0.16] transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#85858b]" strokeWidth={1.5} />
                Refresh
              </button>
              {oauth.connected && (
                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  className="h-9 px-3 rounded-lg text-xs text-[#85858b] hover:text-[#e5484d] transition-colors cursor-pointer"
                >
                  Disconnect
                </button>
              )}
            </div>
          </div>

          {notice && (
            <div className="p-3 rounded-lg bg-[#19191b] border border-white/[0.08] text-xs text-[#a1a1a6]">
              {notice}
            </div>
          )}

          {oauth.connected && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#ededed]">
                  Recent uploads ({videos.length})
                </span>
                {videos.length > 0 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleMakeAllPrivate()}
                    className="h-7 px-2.5 rounded-md bg-[#232325] border border-white/[0.08] text-xs text-[#ededed] hover:border-white/[0.16] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Lock className="w-3 h-3 text-[#85858b]" strokeWidth={1.5} />
                    Make all private
                  </button>
                )}
              </div>

              <div className="divide-y divide-white/[0.06] rounded-xl bg-[#19191b] border border-white/[0.08]">
                {loading && videos.length === 0 ? (
                  <div className="p-4 text-xs text-[#85858b]">Loading channel videos...</div>
                ) : videos.length === 0 ? (
                  <div className="p-4 text-xs text-[#85858b]">No channel videos returned</div>
                ) : (
                  videos.map((v) => (
                    <div key={v.videoId} className="p-3 flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-medium text-[#ededed] truncate">{v.title}</div>
                        <div className="text-xs font-mono-tabular text-[#85858b] flex items-center gap-2">
                          <span>{v.privacyStatus}</span>
                          {v.url && (
                            <a
                              href={v.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[#a1a1a6] hover:text-[#ededed]"
                            >
                              View <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {v.privacyStatus !== 'private' && (
                          <button
                            type="button"
                            onClick={() => void handleMakePrivate(v.videoId)}
                            className="h-7 px-2 rounded bg-[#232325] border border-white/[0.08] text-xs text-[#ededed] hover:border-white/[0.16] transition-colors cursor-pointer"
                          >
                            Private
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(v.videoId)}
                          title="Delete video"
                          className="h-7 w-7 rounded flex items-center justify-center text-[#85858b] hover:text-[#e5484d] hover:bg-[#232325] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
