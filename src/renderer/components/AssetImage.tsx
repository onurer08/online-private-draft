import { memo, useEffect, useState } from 'react';

export function buildAssetProxyUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || !rawUrl.startsWith('https://')) return null;
  return `opd-asset://local/?url=${encodeURIComponent(rawUrl)}`;
}

interface PlayerPortraitProps {
  url: string | null | undefined;
  alt: string;
  className?: string;
}

export function PlayerSilhouetteSvg({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="opdSilGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3B3117" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#1A1508" stopOpacity="0.96" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="40" r="21" fill="url(#opdSilGrad)" />
      <path
        d="M18 118 C20 82, 38 70, 60 70 C82 70, 100 82, 102 118 Z"
        fill="url(#opdSilGrad)"
      />
      <path
        d="M42 40 C42 26, 78 26, 78 40"
        fill="none"
        stroke="rgba(255,235,175,0.18)"
        strokeWidth="1.5"
      />
    </svg>
  );
}

/** Lazy cached player portrait with infinite-loop-safe SVG shadow silhouette fallback */
export const PlayerPortrait = memo(function PlayerPortrait({
  url,
  alt,
  className = '',
}: PlayerPortraitProps) {
  const [failed, setFailed] = useState(false);
  const proxied = buildAssetProxyUrl(url);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!proxied || failed) {
    return <PlayerSilhouetteSvg className={className} />;
  }

  return (
    <img
      src={proxied}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={className}
    />
  );
});

interface FlagImageProps {
  url: string | null | undefined;
  alt: string;
  className?: string;
}

export const FlagImage = memo(function FlagImage({
  url,
  alt,
  className = 'h-3.5 w-5 object-cover',
}: FlagImageProps) {
  const [failed, setFailed] = useState(false);
  const proxied = buildAssetProxyUrl(url);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!proxied || failed) {
    return (
      <span
        className={`inline-block border border-black/30 bg-black/25 ${className}`}
        aria-hidden="true"
      />
    );
  }

  return (
    <img
      src={proxied}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={className}
    />
  );
});
