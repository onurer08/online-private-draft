import { FC27_PLAYER_COLUMNS, FC27_POSITION_CODES } from './fc27Schema';
import type { FaceStats } from './types';

function toFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function clampStat(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(1, Math.min(99, Math.round(value)));
}

function hasValidPrecomputed(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 99;
}

/**
 * Computes the 6 FUT card face stats (PAC/SHO/PAS/DRI/DEF/PHY or GK DIV/HAN/KIC/REF/SPD/POS).
 * Prefers EA FC 27's verified pre-computed `pacdiv/shohan/paskic/driref/defspe/phypos` fields;
 * falls back to standard weighted attribute formulas if any field is absent or out of bounds.
 * Guaranteed never to return NaN and always clamped to [1, 99].
 */
export function computeFaceStats(rawPlayer: Record<string, unknown>): FaceStats {
  const pos1 = toFiniteNumber(rawPlayer.preferredposition1, -1);
  const isGk = pos1 === FC27_POSITION_CODES.GK;

  const pre = FC27_PLAYER_COLUMNS.faceStats;
  const prePac = rawPlayer[pre.pacDiv];
  const preSho = rawPlayer[pre.shoHan];
  const prePas = rawPlayer[pre.pasKic];
  const preDri = rawPlayer[pre.driRef];
  const preDef = rawPlayer[pre.defSpe];
  const prePhy = rawPlayer[pre.phyPos];

  if (
    hasValidPrecomputed(prePac) &&
    hasValidPrecomputed(preSho) &&
    hasValidPrecomputed(prePas) &&
    hasValidPrecomputed(preDri) &&
    hasValidPrecomputed(preDef) &&
    hasValidPrecomputed(prePhy)
  ) {
    return {
      pac: clampStat(prePac),
      sho: clampStat(preSho),
      pas: clampStat(prePas),
      dri: clampStat(preDri),
      def: clampStat(preDef),
      phy: clampStat(prePhy),
      isGk,
    };
  }

  const g = (key: string): number => toFiniteNumber(rawPlayer[key], 50);

  if (isGk) {
    return {
      pac: clampStat(g('gkdiving')),
      sho: clampStat(g('gkhandling')),
      pas: clampStat(g('gkkicking')),
      dri: clampStat(g('gkreflexes')),
      def: clampStat(g('sprintspeed') * 0.55 + g('acceleration') * 0.45),
      phy: clampStat(g('gkpositioning')),
      isGk: true,
    };
  }

  const pac = g('acceleration') * 0.45 + g('sprintspeed') * 0.55;
  const sho =
    g('positioning') * 0.05 +
    g('finishing') * 0.45 +
    g('shotpower') * 0.2 +
    g('longshots') * 0.2 +
    g('volleys') * 0.05 +
    g('penalties') * 0.05;
  const pas =
    g('vision') * 0.2 +
    g('crossing') * 0.2 +
    g('freekickaccuracy') * 0.05 +
    g('shortpassing') * 0.35 +
    g('longpassing') * 0.15 +
    g('curve') * 0.05;
  const dri =
    g('agility') * 0.1 +
    g('balance') * 0.05 +
    g('reactions') * 0.05 +
    g('ballcontrol') * 0.35 +
    g('dribbling') * 0.45;
  const def =
    g('interceptions') * 0.2 +
    g('headingaccuracy') * 0.1 +
    g('defensiveawareness') * 0.3 +
    g('standingtackle') * 0.3 +
    g('slidingtackle') * 0.1;
  const phy =
    g('jumping') * 0.05 + g('stamina') * 0.25 + g('strength') * 0.5 + g('aggression') * 0.2;

  return {
    pac: clampStat(pac),
    sho: clampStat(sho),
    pas: clampStat(pas),
    dri: clampStat(dri),
    def: clampStat(def),
    phy: clampStat(phy),
    isGk: false,
  };
}
