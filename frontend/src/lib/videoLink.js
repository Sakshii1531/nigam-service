import { resolveMediaUrl } from './apiClient';

// Academy videos are an uploaded file, a direct video link or a YouTube link.

const YOUTUBE_HOSTS = ['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'youtu.be'];

/** The video id in a YouTube link (watch, share, shorts, embed or live), or null. */
export function youtubeId(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (!YOUTUBE_HOSTS.includes(host)) return null;
    const parts = u.pathname.split('/').filter(Boolean);
    const id = host === 'youtu.be' ? parts[0] : u.searchParams.get('v') || (['embed', 'shorts', 'live', 'v'].includes(parts[0]) ? parts[1] : null);
    return /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch {
    return null;
  }
}

/** The chosen thumbnail, or YouTube's own picture when none was added. */
export function videoThumbnail(video) {
  if (video?.thumbnailUrl) return resolveMediaUrl(video.thumbnailUrl);
  const id = youtubeId(video?.url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}

const words = (video) => [video.title, video.description, video.category, video.language, ...(video.tags || [])].filter(Boolean).join(' ').toLowerCase();

/** Every word typed must appear in the title, explanation, category, language or tags. */
export function matchesSearch(video, search) {
  const text = words(video);
  return search.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

/** Other videos with the same category or shared tags, closest first. */
export function relatedVideos(video, videos, limit = 6) {
  const tags = new Set((video.tags || []).map((t) => t.toLowerCase()));
  return videos
    .filter((v) => v.id !== video.id)
    .map((v) => ({ v, score: (v.category && v.category === video.category ? 3 : 0) + (v.tags || []).filter((t) => tags.has(t.toLowerCase())).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.v);
}
