import { useState } from 'react';
import { resolveMediaUrl } from '../../lib/apiClient';
import { videoThumbnail, youtubeId } from '../../lib/videoLink';

/** Plays a YouTube link or a video file, with the player's own play, pause and full-screen buttons. */
export default function TrainingVideoPlayer({ video, autoPlay = false }) {
  const [failedUrl, setFailedUrl] = useState('');
  const id = youtubeId(video.url);
  if (id) {
    return (
      <iframe
        title={video.title || 'Training video'}
        src={`https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1${autoPlay ? '&autoplay=1' : ''}`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-full bg-black"
      />
    );
  }
  if (failedUrl === video.url) {
    return <div role="alert" className="flex aspect-video w-full items-center justify-center bg-slate-900 p-6 text-center text-sm text-white">This video cannot be played here. Use a YouTube link, or a direct MP4 or WebM video.</div>;
  }
  return (
    <video
      key={video.url}
      src={resolveMediaUrl(video.url)}
      poster={videoThumbnail(video) || undefined}
      controls
      autoPlay={autoPlay}
      playsInline
      onError={() => setFailedUrl(video.url)}
      className="aspect-video w-full bg-black object-contain"
    />
  );
}
