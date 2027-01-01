import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { POSITION_LABELS } from '../../shared/constants';
import type { ClubEntry, PlayerCatalogEntry } from '../../shared/types';
import { FlagImage, PlayerPortrait } from './AssetImage';
import { ClubCrest } from './ClubCrest';

interface PlayerCardProps {
  player: PlayerCatalogEntry;
  club?: ClubEntry;
  selected?: boolean;
  dimmed?: boolean;
  sheen?: boolean;
  size?: 'md' | 'lg' | 'sm';
  badgeText?: string;
  badgeTone?: 'volt' | 'danger' | 'warn';
  onClick?: () => void;
  onMouseEnter?: () => void;
}

export const PlayerCard = memo(function PlayerCard({
  player,
  club,
  selected = false,
  dimmed = false,
  sheen = false,
  size = 'lg',
  badgeText,
  badgeTone = 'volt',
  onClick,
  onMouseEnter,
}: PlayerCardProps) {
  const { t } = useTranslation();
  const isElite = player.overall >= 88;
  const posLabel = POSITION_LABELS[player.primaryPos] ?? 'CM';
  const statLabels = player.stats.isGk
    ? (['DIV', 'HAN', 'KIC', 'REF', 'SPD', 'POS'] as const)
    : (['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY'] as const);
  const statValues = [
    player.stats.pac,
    player.stats.sho,
    player.stats.pas,
    player.stats.dri,
    player.stats.def,
    player.stats.phy,
  ];

  const dims =
    size === 'lg'
      ? 'w-[192px] h-[280px]'
      : size === 'md'
        ? 'w-[162px] h-[238px]'
        : 'w-[116px] h-[168px]';

  const gradId = `opdGold_${player.playerId}_${size}`;
  const borderColor = selected ? '#B8FF2C' : isElite ? '#FFF0B2' : '#8A6B1C';

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      className={`group relative flex flex-col text-left transition-transform duration-150 ease-out focus:outline-none ${dims} ${
        selected ? 'z-20 -translate-y-2 scale-[1.06]' : 'hover:-translate-y-1 hover:scale-[1.02]'
      } ${dimmed ? 'opacity-65' : 'opacity-100'}`}
    >
      {/* Multi-layered Metallic Gold Foil FUT Shield SVG (lower bevel clears all 6 stats!) */}
      <svg
        viewBox="0 0 200 296"
        className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-[0_10px_18px_rgba(0,0,0,0.65)]"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={isElite ? '#F8E39A' : '#EED078'} />
            <stop offset="46%" stopColor={isElite ? '#D9AF3C' : '#C59B38'} />
            <stop offset="100%" stopColor={isElite ? '#6E4E0D' : '#7A5C16'} />
          </linearGradient>
          <linearGradient id={`${gradId}_inner`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFF7D6" stopOpacity="0.32" />
            <stop offset="50%" stopColor="#C8A03A" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#261C06" stopOpacity="0.38" />
          </linearGradient>
        </defs>
        <path
          d="M16 14 L52 4 H148 L184 14 L196 34 V252 L100 292 L4 252 V34 Z"
          fill={`url(#${gradId})`}
          stroke={borderColor}
          strokeWidth={selected ? 5 : 2.5}
        />
        <path
          d="M21 20 L54 11 H146 L179 20 L189 37 V247 L100 284 L11 247 V37 Z"
          fill={`url(#${gradId}_inner)`}
          stroke="rgba(255,244,200,0.45)"
          strokeWidth="1"
        />
        <path
          d="M14 142 L100 92 L186 142"
          fill="none"
          stroke="rgba(255,244,200,0.16)"
          strokeWidth="1.2"
        />
        <line x1="20" y1="176" x2="180" y2="176" stroke="rgba(42,31,8,0.45)" strokeWidth="1.5" />
        <line x1="100" y1="183" x2="100" y2="250" stroke="rgba(42,31,8,0.28)" strokeWidth="1" />
      </svg>

      {/* Optional high-rated sheen sweep overlay */}
      {(sheen || isElite) && (
        <div
          className={`pointer-events-none absolute inset-0 overflow-hidden ${
            sheen ? 'card-sheen-active' : ''
          }`}
          style={{
            clipPath: 'polygon(8% 5%, 26% 1.5%, 74% 1.5%, 92% 5%, 98% 12%, 98% 85%, 50% 98.5%, 2% 85%, 2% 12%)',
          }}
        />
      )}

      {badgeText && (
        <div
          className={`chamfer-badge absolute -top-2.5 right-1 z-30 px-2 py-0.5 font-display text-[11px] font-extrabold uppercase tracking-wider ${
            badgeTone === 'volt'
              ? 'bg-[#B8FF2C] text-[#080A0D]'
              : badgeTone === 'warn'
                ? 'bg-[#F5A623] text-[#080A0D]'
                : 'bg-[#E5484D] text-white'
          }`}
        >
          {badgeText}
        </div>
      )}

      {/* Content */}
      <div className="relative z-10 flex h-full w-full flex-col px-3 pt-3.5 pb-6 text-[#221804]">
        {/* Top Row: Left OVR/Pos/Flag/Crest + Right Portrait */}
        <div className="relative flex min-h-0 flex-1">
          <div className="flex w-[32%] flex-col items-center pt-0.5">
            <span
              className={`font-display font-extrabold leading-none tabular-nums ${
                size === 'lg' ? 'text-[34px]' : size === 'md' ? 'text-[28px]' : 'text-[20px]'
              }`}
            >
              {player.overall}
            </span>
            <span
              className={`font-display font-bold uppercase leading-tight tracking-wider ${
                size === 'lg' ? 'text-[13px]' : size === 'md' ? 'text-[11px]' : 'text-[9px]'
              }`}
            >
              {posLabel}
            </span>
            <div className="mt-1 flex flex-col items-center gap-1">
              <FlagImage
                url={player.flagUrl}
                alt={String(player.nationalityId)}
                className={size === 'sm' ? 'h-2.5 w-3.5 object-cover' : 'h-3 w-4.5 object-cover'}
              />
              {size !== 'sm' && <ClubCrest club={club} size={size === 'lg' ? 22 : 18} />}
            </div>
          </div>

          <div className="relative flex flex-1 items-end justify-center overflow-hidden">
            <PlayerPortrait
              url={player.portraitUrl}
              alt={player.shortName}
              className={
                size === 'lg'
                  ? 'h-[112px] w-[112px] object-contain object-bottom'
                  : size === 'md'
                    ? 'h-[90px] w-[90px] object-contain object-bottom'
                    : 'h-[66px] w-[66px] object-contain object-bottom'
              }
            />
          </div>
        </div>

        {/* Nameplate */}
        <div
          className={`mt-1 truncate text-center font-display font-extrabold uppercase tracking-tight ${
            size === 'lg' ? 'text-[17px]' : size === 'md' ? 'text-[14px]' : 'text-[11px]'
          }`}
        >
          {player.shortName || player.name}
        </div>

        {/* 2x3 Face Stats Block */}
        {size !== 'sm' && (
          <div className="mt-1 grid grid-cols-2 gap-x-3.5 gap-y-0.5 px-3 pb-2 text-[11px] font-bold tabular-nums">
            {[0, 1, 2].map((row) => {
              const leftIdx = row;
              const rightIdx = row + 3;
              return (
                <div key={row} className="contents">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-[13px] font-extrabold">{statValues[leftIdx]}</span>
                    <span className="text-[9.5px] font-semibold opacity-75">
                      {t(`draft.stats.${statLabels[leftIdx]}`)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-display text-[13px] font-extrabold">{statValues[rightIdx]}</span>
                    <span className="text-[9.5px] font-semibold opacity-75">
                      {t(`draft.stats.${statLabels[rightIdx]}`)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </button>
  );
});

interface MiniPitchCardProps {
  player?: PlayerCatalogEntry;
  posLabel: string;
  isCaptain?: boolean;
  selected?: boolean;
  recommended?: boolean;
  locked?: boolean;
  immune?: boolean;
  emptyActionLabel?: string;
  disabled?: boolean;
  onClick?: () => void;
}

export const MiniPitchCard = memo(function MiniPitchCard({
  player,
  posLabel,
  isCaptain = false,
  selected = false,
  recommended = false,
  locked = false,
  immune = false,
  emptyActionLabel,
  disabled = false,
  onClick,
}: MiniPitchCardProps) {
  if (!player) {
    return (
      <button
        type="button"
        data-slot-empty="true"
        disabled={disabled}
        onClick={onClick}
        className={`flex h-[64px] w-[72px] flex-col items-center justify-center rounded-[4px] border transition-colors lg:h-[72px] lg:w-[78px] ${
          selected
            ? 'border-[#B8FF2C] bg-[#B8FF2C]/20 text-[#B8FF2C]'
            : recommended
              ? 'border-[#B8FF2C] bg-[#16200B]/95 text-[#B8FF2C] shadow-[0_0_0_1px_rgba(184,255,44,0.45)]'
              : 'border-dashed border-white/30 bg-[#0A0F14]/85 text-[#C6D0DC] hover:border-[#B8FF2C] hover:bg-[#171D24]'
        } ${disabled ? 'cursor-default opacity-60' : ''}`}
      >
        <span className="font-display text-[14px] font-extrabold leading-none lg:text-[15px]">{posLabel}</span>
        {emptyActionLabel && (
          <span className="mt-1 font-display text-[11px] font-bold uppercase leading-none text-[#B8FF2C]">
            {emptyActionLabel}
          </span>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`group relative flex h-[64px] w-[72px] flex-col justify-between overflow-hidden rounded-[4px] border p-1 text-left transition-transform lg:h-[72px] lg:w-[78px] ${
        selected
          ? 'scale-105 border-[#B8FF2C] bg-gradient-to-b from-[#3E3516] to-[#1A1609] text-white'
          : locked
            ? 'border-[#F5A623] bg-gradient-to-b from-[#3B2E12] to-[#171207] text-white'
            : immune
              ? 'border-white/25 bg-[#1A2029] text-white/75'
              : 'border-[#D9B24C]/85 bg-gradient-to-b from-[#EED078] via-[#C59B38] to-[#7A5C16] text-[#1D1403] hover:scale-[1.04] hover:border-[#B8FF2C]'
      } ${disabled ? 'cursor-default' : ''}`}
    >
      {isCaptain && (
        <span className="absolute top-0 right-0 z-20 rounded-bl-[3px] bg-[#080A0D] px-1 font-display text-[9px] font-extrabold text-[#B8FF2C]">
          C
        </span>
      )}
      {locked && (
        <span className="absolute top-0 right-0 z-20 rounded-bl-[3px] bg-[#F5A623] px-1 font-display text-[9px] font-extrabold text-[#080A0D]">
          L
        </span>
      )}

      {/* Top row: OVR/POS + real miniface portrait */}
      <div className="relative flex min-h-0 flex-1 items-end">
        <div className="z-10 flex flex-col items-start pl-0.5 leading-none">
          <span
            className={`font-display text-[15px] font-extrabold tabular-nums lg:text-[16px] ${
              selected || locked || immune ? 'text-[#F4D980]' : 'text-[#1D1403]'
            }`}
          >
            {player.overall}
          </span>
          <span
            className={`font-display text-[9px] font-bold uppercase ${
              selected || locked || immune ? 'text-[#C6D0DC]' : 'text-[#3A2906]'
            }`}
          >
            {POSITION_LABELS[player.primaryPos] ?? posLabel}
          </span>
        </div>
        <div className="pointer-events-none absolute -right-0.5 bottom-0 flex h-[44px] w-[44px] items-end justify-end lg:h-[48px] lg:w-[48px]">
          <PlayerPortrait
            url={player.portraitUrl}
            alt={player.shortName}
            className="h-[44px] w-[44px] object-contain object-bottom lg:h-[48px] lg:w-[48px]"
          />
        </div>
      </div>

      {/* Bottom Nameplate */}
      <div
        className={`mt-0.5 w-full truncate rounded-[2px] px-1 py-0.5 text-center font-display text-[9.5px] font-extrabold uppercase leading-none tracking-tight lg:text-[10px] ${
          selected || locked || immune ? 'bg-black/45 text-white' : 'bg-black/15 text-[#1D1403]'
        }`}
      >
        {player.shortName || player.name}
      </div>
    </button>
  );
});
