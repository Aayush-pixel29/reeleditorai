import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface StoredYouTubeToken {
  access_token: string;
  refresh_token: string;
  expiry_date: number;
  channel?: {
    id: string;
    title: string;
    customUrl?: string;
  };
}

const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube',
  'https://www.googleapis.com/auth/youtube.upload',
].join(' ');

export function getYouTubeOAuthConfig() {
  const clientId = (process.env.YOUTUBE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || '').trim();
  const redirectUri = (
    process.env.YOUTUBE_REDIRECT_URI || 'http://127.0.0.1:3000/api/youtube/oauth/callback'
  ).trim();
  return {
    configured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectUri,
  };
}

export async function readStoredYouTubeToken(tokenPath: string): Promise<StoredYouTubeToken | null> {
  try {
    const raw = await fs.readFile(tokenPath, 'utf8');
    const parsed = JSON.parse(raw) as StoredYouTubeToken;
    if (parsed && parsed.refresh_token) return parsed;
    return null;
  } catch {
    return null;
  }
}

export async function writeStoredYouTubeToken(
  tokenPath: string,
  token: StoredYouTubeToken
): Promise<void> {
  await fs.writeFile(tokenPath, JSON.stringify(token, null, 2), { encoding: 'utf8', mode: 0o600 });
}

export function buildYouTubeAuthUrl(state: string): string {
  const { clientId, redirectUri } = getYouTubeOAuthConfig();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: YOUTUBE_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function createOAuthState(): string {
  return crypto.randomBytes(16).toString('hex');
}

export async function exchangeCodeForYouTubeToken(
  code: string,
  tokenPath: string
): Promise<StoredYouTubeToken> {
  const { clientId, clientSecret, redirectUri } = getYouTubeOAuthConfig();
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Failed to exchange OAuth code.');
  }

  const existing = await readStoredYouTubeToken(tokenPath);
  const refreshToken = data.refresh_token || existing?.refresh_token || '';
  if (!refreshToken) {
    throw new Error('Google did not return a refresh_token. Revoke access and re-consent with prompt=consent.');
  }

  const channel = await fetchMyYouTubeChannel(data.access_token).catch(() => undefined);
  const stored: StoredYouTubeToken = {
    access_token: data.access_token,
    refresh_token: refreshToken,
    expiry_date: Date.now() + (data.expires_in || 3500) * 1000,
    channel,
  };
  await writeStoredYouTubeToken(tokenPath, stored);
  return stored;
}

export async function getValidYouTubeAccessToken(tokenPath: string): Promise<StoredYouTubeToken> {
  const stored = await readStoredYouTubeToken(tokenPath);
  if (!stored) {
    throw new Error('No YouTube account connected yet. Click "Connect YouTube Account" first.');
  }
  if (stored.access_token && Date.now() < stored.expiry_date - 60_000) {
    return stored;
  }

  const { clientId, clientSecret } = getYouTubeOAuthConfig();
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: stored.refresh_token,
      grant_type: 'refresh_token',
    }),
  });
  const data = (await resp.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Failed to refresh YouTube token.');
  }

  const updated: StoredYouTubeToken = {
    ...stored,
    access_token: data.access_token,
    expiry_date: Date.now() + (data.expires_in || 3500) * 1000,
  };
  await writeStoredYouTubeToken(tokenPath, updated);
  return updated;
}

export async function fetchMyYouTubeChannel(accessToken: string) {
  const resp = await fetch(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const data = (await resp.json()) as {
    items?: { id: string; snippet?: { title?: string; customUrl?: string } }[];
  };
  const first = data.items?.[0];
  if (!first) return undefined;
  return {
    id: first.id,
    title: first.snippet?.title || 'YouTube Channel',
    customUrl: first.snippet?.customUrl,
  };
}

export async function listMyYouTubeVideos(tokenPath: string) {
  const token = await getValidYouTubeAccessToken(tokenPath);
  const resp = await fetch(
    'https://www.googleapis.com/youtube/v3/search?part=snippet&forMine=true&type=video&order=date&maxResults=15',
    { headers: { Authorization: `Bearer ${token.access_token}` } }
  );
  const data = (await resp.json()) as {
    items?: {
      id?: { videoId?: string };
      snippet?: { title?: string; publishedAt?: string; thumbnails?: { default?: { url?: string } } };
    }[];
    error?: { message?: string };
  };
  if (!resp.ok) {
    throw new Error(data.error?.message || `YouTube API returned HTTP ${resp.status}`);
  }
  const ids = (data.items || []).map((i) => i.id?.videoId).filter(Boolean) as string[];
  const statusMap = new Map<string, string>();
  if (ids.length > 0) {
    const detailsResp = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=status&id=${encodeURIComponent(ids.join(','))}`,
      { headers: { Authorization: `Bearer ${token.access_token}` } }
    );
    const detailsData = (await detailsResp.json()) as {
      items?: { id?: string; status?: { privacyStatus?: string } }[];
    };
    for (const v of detailsData.items || []) {
      if (v.id && v.status?.privacyStatus) statusMap.set(v.id, v.status.privacyStatus);
    }
  }
  return (data.items || []).map((item) => {
    const videoId = item.id?.videoId || '';
    return {
      videoId,
      title: item.snippet?.title || '',
      publishedAt: item.snippet?.publishedAt || '',
      thumbnail: item.snippet?.thumbnails?.default?.url || '',
      privacyStatus: statusMap.get(videoId) || 'unknown',
      url: videoId ? `https://youtube.com/shorts/${videoId}` : '',
    };
  });
}

export async function updateYouTubeVideoPrivacy(
  tokenPath: string,
  videoId: string,
  privacyStatus: 'public' | 'unlisted' | 'private'
) {
  const token = await getValidYouTubeAccessToken(tokenPath);
  const resp = await fetch('https://www.googleapis.com/youtube/v3/videos?part=status', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: videoId,
      status: { privacyStatus },
    }),
  });
  const data = (await resp.json()) as { id?: string; status?: { privacyStatus?: string }; error?: { message?: string } };
  if (!resp.ok) {
    throw new Error(data.error?.message || `Failed to update privacy (${resp.status})`);
  }
  return { videoId, privacyStatus: data.status?.privacyStatus || privacyStatus };
}

export async function deleteYouTubeVideo(tokenPath: string, videoId: string) {
  const token = await getValidYouTubeAccessToken(tokenPath);
  const resp = await fetch(`https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Failed to delete video (${resp.status}): ${txt.slice(0, 200)}`);
  }
  return { deleted: true, videoId };
}

export async function uploadVideoToYouTube(options: {
  tokenPath: string;
  videoFilePath: string;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: 'public' | 'unlisted' | 'private';
  selfDeclaredMadeForKids: boolean;
  containsSyntheticMedia?: boolean;
}) {
  const token = await getValidYouTubeAccessToken(options.tokenPath);
  const fileBuffer = await fs.readFile(options.videoFilePath);
  const mimeType = options.videoFilePath.endsWith('.webm') ? 'video/webm' : 'video/mp4';

  // Step 1: Initiate resumable upload session
  const initResp = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token.access_token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(fileBuffer.length),
        'X-Upload-Content-Type': mimeType,
      },
      body: JSON.stringify({
        snippet: {
          title: options.title.slice(0, 100),
          description: options.description.slice(0, 5000),
          tags: options.tags.slice(0, 30),
          categoryId: '22', // People & Blogs / Entertainment Shorts
        },
        status: {
          privacyStatus: options.privacyStatus,
          selfDeclaredMadeForKids: options.selfDeclaredMadeForKids,
          containsSyntheticMedia: Boolean(options.containsSyntheticMedia),
        },
      }),
    }
  );

  if (!initResp.ok) {
    const errText = await initResp.text();
    throw new Error(`YouTube upload init failed (${initResp.status}): ${errText.slice(0, 300)}`);
  }

  const uploadUrl = initResp.headers.get('location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return a resumable upload URL.');
  }

  // Step 2: Upload video bytes
  const putResp = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
      'Content-Length': String(fileBuffer.length),
    },
    body: fileBuffer,
  });

  const uploaded = (await putResp.json()) as {
    id?: string;
    snippet?: { title?: string };
    status?: { privacyStatus?: string };
    error?: { message?: string };
  };

  if (!putResp.ok || !uploaded.id) {
    throw new Error(uploaded.error?.message || `YouTube video upload failed (${putResp.status}).`);
  }

  // Phase 4: Read `status.privacyStatus` back directly from YouTube API instead of trusting POST input.
  let verifiedPrivacyStatus = uploaded.status?.privacyStatus || options.privacyStatus;
  let privacyVerified = false;
  try {
    const verifyResp = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=status&id=${encodeURIComponent(uploaded.id)}`,
      { headers: { Authorization: `Bearer ${token.access_token}` } }
    );
    if (verifyResp.ok) {
      const verifyData = (await verifyResp.json()) as {
        items?: { status?: { privacyStatus?: string } }[];
      };
      const actual = verifyData.items?.[0]?.status?.privacyStatus;
      if (actual) {
        verifiedPrivacyStatus = actual;
        privacyVerified = true;
      }
    }
  } catch {
    // keep honest privacyVerified = false
  }

  return {
    videoId: uploaded.id,
    title: uploaded.snippet?.title || options.title,
    privacyStatus: verifiedPrivacyStatus,
    privacyVerified,
    containsSyntheticMedia: Boolean(options.containsSyntheticMedia),
    url: `https://youtube.com/shorts/${uploaded.id}`,
    studioUrl: `https://studio.youtube.com/video/${uploaded.id}/edit`,
  };
}
