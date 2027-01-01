import type { VaultCategory } from '../db/database';

function extractYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function isYouTubePlaylistUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
      return parsed.pathname.startsWith('/playlist') || parsed.searchParams.has('list');
    }
  } catch {
    return false;
  }
  return false;
}

export function sanitizeHttpUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2000) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeThumbnailUrl(raw: string | undefined): string | undefined {
  const safe = sanitizeHttpUrl(raw);
  if (!safe) return undefined;
  try {
    const parsed = new URL(safe);
    return parsed.protocol === 'https:' && parsed.hostname === 'img.youtube.com'
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function detectVaultCategory(url: string): {
  category: VaultCategory | null;
  thumbnailUrl?: string;
} {
  const safe = sanitizeHttpUrl(url);
  if (!safe) return { category: null };
  const videoId = extractYouTubeVideoId(safe);
  const isPlaylist = isYouTubePlaylistUrl(safe);

  if (isPlaylist && !videoId) {
    return { category: 'youtube-playlist' };
  }
  if (videoId) {
    return {
      category: isPlaylist ? 'youtube-playlist' : 'youtube-video',
      thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    };
  }
  return { category: null };
}

export function getDomainLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  // Reject explicit non-http(s) schemes like javascript:, data:, vbscript:, file:
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return '';
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return sanitizeHttpUrl(candidate) ?? '';
}
