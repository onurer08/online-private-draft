import { memo, useEffect, useMemo, useState } from 'react';
import { FC27_ASSETS } from '../../shared/fc27Schema';
import type { ClubEntry } from '../../shared/types';
import { buildAssetProxyUrl } from './AssetImage';

interface ClubCrestProps {
  club: Pick<ClubEntry, 'teamId' | 'name' | 'color1' | 'color2' | 'color3' | 'crestUrl'> | undefined;
  size?: number;
  className?: string;
}

function rgbStr(c: { r: number; g: number; b: number } | undefined, fallback: string): string {
  if (!c) return fallback;
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}

function clubInitials(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'FC';
  if (words.length === 1) return words[0]!.slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

export const ClubCrest = memo(function ClubCrest({ club, size = 32, className = '' }: ClubCrestProps) {
  const [candidateIdx, setCandidateIdx] = useState(0);

  const candidates = useMemo(() => {
    if (!club) return [] as string[];
    const urls: string[] = [];
    const pushUnique = (raw: string | null | undefined) => {
      if (!raw) return;
      const proxied = buildAssetProxyUrl(raw);
      if (proxied && !urls.includes(proxied)) urls.push(proxied);
    };
    pushUnique(club.crestUrl);
    if (club.teamId > 0) {
      pushUnique(FC27_ASSETS.clubCrestFallbackUrl(club.teamId));
      pushUnique(FC27_ASSETS.clubCrestSecondaryFallbackUrl(club.teamId));
    }
    return urls;
  }, [club]);

  useEffect(() => {
    setCandidateIdx(0);
  }, [club?.teamId, club?.crestUrl]);

  if (!club) {
    return (
      <svg width={size} height={size} viewBox="0 0 40 46" className={className} aria-hidden="true">
        <path
          d="M20 2 L36 8 V24 C36 34 28 41 20 44 C12 41 4 34 4 24 V8 Z"
          fill="#171D24"
          stroke="rgba(255,255,255,0.2)"
          strokeWidth="1.5"
        />
      </svg>
    );
  }

  const activeSrc = candidates[candidateIdx] ?? null;

  if (activeSrc) {
    return (
      <img
        src={activeSrc}
        alt={club.name}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setCandidateIdx((prev) => prev + 1)}
        style={{ width: size, height: size }}
        className={`object-contain shrink-0 ${className}`}
      />
    );
  }

  const primary = rgbStr(club.color1, '#232B35');
  const secondary = rgbStr(club.color2, '#F4F6F8');
  const accent = rgbStr(club.color3, '#B8FF2C');
  const lum = (club.color1.r * 299 + club.color1.g * 587 + club.color1.b * 114) / 1000;
  const textFill = lum > 155 ? '#0B0E12' : '#F4F6F8';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 46"
      className={`shrink-0 ${className}`}
      aria-label={club.name}
    >
      <path
        d="M20 2 L36 8 V24 C36 34 28 41 20 44 C12 41 4 34 4 24 V8 Z"
        fill={primary}
        stroke={secondary}
        strokeWidth="2.2"
      />
      <path d="M20 4 V42" stroke={accent} strokeWidth="1.2" opacity="0.55" />
      <rect x="6" y="16" width="28" height="12" fill="rgba(0,0,0,0.45)" />
      <text
        x="20"
        y="25.5"
        textAnchor="middle"
        fill={textFill}
        fontSize="10"
        fontWeight="800"
        fontFamily="Barlow Condensed, sans-serif"
        letterSpacing="0.5"
      >
        {clubInitials(club.name)}
      </text>
    </svg>
  );
});
