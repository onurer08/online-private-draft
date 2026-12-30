import {
  BENCH_SLOT_GROUPS,
  CAPTAIN_FALLBACK_THRESHOLDS,
  DRAFT_MIN_OVR_EUROPE,
  DRAFT_MIN_OVR_STARS_LEAGUES,
  DRAFT_TIER_WEIGHTS,
  FORMATIONS_CATALOG,
  INCLUDE_LOWER_EURO_LEAGUES,
  OFFER_SIZE,
  POSITION_FAMILY,
  RESERVE_SLOT_GROUPS,
  STARTING_XI_SIZE,
  getFormationById,
  positionGroupOf,
} from './constants';
import {
  EUROPEAN_LOWER_LEAGUE_IDS,
  EUROPEAN_REST_OF_WORLD_TEAM_IDS,
  EUROPEAN_TOP_LEAGUE_IDS,
  EXCLUDED_LEAGUE_IDS,
  EXCLUDED_TEAM_IDS,
  FC27_LEAGUE_IDS,
  FC27_SPECIAL_IDS,
} from './fc27Schema';
import type {
  ClubEntry,
  DraftOffer,
  DraftRoster,
  DraftSlotAssignment,
  FunMultiplier,
  ManagerEntry,
  PlayerCatalogEntry,
} from './types';

export interface SeededRng {
  next: () => number;
}

/** Deterministic Mulberry32 PRNG for reproducible tests & fair tie-breaks */
export function createSeededRng(seed: number): SeededRng {
  let state = seed >>> 0;
  return {
    next: () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

const EURO_TOP_SET = new Set<number>(EUROPEAN_TOP_LEAGUE_IDS);
const EURO_LOWER_SET = new Set<number>(EUROPEAN_LOWER_LEAGUE_IDS);

export function isEligibleDraftLeagueAndOvr(
  leagueId: number,
  teamId: number,
  overall: number,
  includeLowerEuro: boolean = INCLUDE_LOWER_EURO_LEAGUES,
): boolean {
  if (EXCLUDED_LEAGUE_IDS.has(leagueId) || EXCLUDED_TEAM_IDS.has(teamId)) return false;

  const isEuroTop = EURO_TOP_SET.has(leagueId);
  const isEuroLower = includeLowerEuro && EURO_LOWER_SET.has(leagueId);
  const isEuroRow =
    leagueId === FC27_LEAGUE_IDS.restOfWorldMen && EUROPEAN_REST_OF_WORLD_TEAM_IDS.has(teamId);

  if (isEuroTop || isEuroLower || isEuroRow) {
    return overall >= DRAFT_MIN_OVR_EUROPE;
  }
  if (leagueId === FC27_LEAGUE_IDS.mls || leagueId === FC27_LEAGUE_IDS.saudiProLeague) {
    return overall >= DRAFT_MIN_OVR_STARS_LEAGUES;
  }
  return false;
}

export function isPlayableMensClub(
  teamId: number,
  leagueId: number,
  teamGender: number,
  teamName: string,
): boolean {
  if (teamGender !== FC27_SPECIAL_IDS.genderMale) return false;
  if (EXCLUDED_LEAGUE_IDS.has(leagueId) || EXCLUDED_TEAM_IDS.has(teamId)) return false;
  if (!teamName || teamName.startsWith('*')) return false;
  return true;
}

export function filterEligiblePlayers(
  players: readonly (PlayerCatalogEntry & { gender?: number })[],
  includeLowerEuro: boolean = INCLUDE_LOWER_EURO_LEAGUES,
): PlayerCatalogEntry[] {
  const seen = new Set<number>();
  const out: PlayerCatalogEntry[] = [];
  for (const p of players) {
    if (seen.has(p.playerId)) continue;
    if (p.gender !== undefined && p.gender !== FC27_SPECIAL_IDS.genderMale) continue;
    if (!isEligibleDraftLeagueAndOvr(p.leagueId, p.fromTeamId, p.overall, includeLowerEuro)) {
      continue;
    }
    seen.add(p.playerId);
    out.push(p);
  }
  return out;
}

export function filterPlayableClubs(
  clubs: readonly (ClubEntry & { gender?: number })[],
): ClubEntry[] {
  return clubs.filter((c) =>
    isPlayableMensClub(c.teamId, c.leagueId, c.gender ?? FC27_SPECIAL_IDS.genderMale, c.name),
  );
}

export function createEmptyRoster(): DraftRoster {
  const slots: DraftSlotAssignment[] = [];
  for (let i = 0; i < STARTING_XI_SIZE; i++) {
    slots.push({ slotIndex: i, kind: 'XI', requiredPos: null, requiredGroup: 'ANY', playerId: null });
  }
  for (let i = 0; i < BENCH_SLOT_GROUPS.length; i++) {
    const grp = BENCH_SLOT_GROUPS[i] ?? 'ANY';
    slots.push({
      slotIndex: STARTING_XI_SIZE + i,
      kind: 'BENCH',
      requiredPos: null,
      requiredGroup: grp,
      playerId: null,
    });
  }
  for (let i = 0; i < RESERVE_SLOT_GROUPS.length; i++) {
    const grp = RESERVE_SLOT_GROUPS[i] ?? 'ANY';
    slots.push({
      slotIndex: STARTING_XI_SIZE + BENCH_SLOT_GROUPS.length + i,
      kind: 'RESERVE',
      requiredPos: null,
      requiredGroup: grp,
      playerId: null,
    });
  }
  return {
    formationId: null,
    captainPlayerId: null,
    managerId: null,
    slots,
    isReady: false,
  };
}

export function applyFormationToRoster(roster: DraftRoster, formationId: number): DraftRoster {
  const def = getFormationById(formationId);
  if (!def) throw new Error(`Unknown formation ID: ${formationId}`);
  const slots = roster.slots.map((slot) => {
    if (slot.kind !== 'XI') return slot;
    const pos = def.positions[slot.slotIndex] ?? 14;
    return {
      ...slot,
      requiredPos: pos,
      requiredGroup: positionGroupOf(pos),
    };
  });
  return { ...roster, formationId, slots };
}

/** Find the best XI slot for a drafted captain matching primary -> alt -> position group */
export function findBestSlotForCaptain(
  roster: DraftRoster,
  player: PlayerCatalogEntry,
): number {
  const emptyXi = roster.slots.filter((s) => s.kind === 'XI' && s.playerId === null);
  if (emptyXi.length === 0) return -1;

  const exact = emptyXi.find((s) => s.requiredPos === player.primaryPos);
  if (exact) return exact.slotIndex;

  const alt = emptyXi.find((s) => s.requiredPos !== null && player.altPositions.includes(s.requiredPos));
  if (alt) return alt.slotIndex;

  const group = positionGroupOf(player.primaryPos);
  const sameGroup = emptyXi.find((s) => s.requiredGroup === group);
  if (sameGroup) return sameGroup.slotIndex;

  // Never put an outfield captain in GK slot if another empty slot exists
  const nonGk = emptyXi.find((s) => s.requiredGroup !== 'GK');
  return (nonGk ?? emptyXi[0])?.slotIndex ?? -1;
}

export function swapRosterSlots(roster: DraftRoster, slotA: number, slotB: number): DraftRoster {
  if (slotA === slotB || slotA < 0 || slotA >= roster.slots.length || slotB < 0 || slotB >= roster.slots.length) {
    return roster;
  }
  const a = roster.slots[slotA];
  const b = roster.slots[slotB];
  if (!a || !b) return roster;
  const slots = roster.slots.map((s) => {
    if (s.slotIndex === slotA) return { ...s, playerId: b.playerId };
    if (s.slotIndex === slotB) return { ...s, playerId: a.playerId };
    return s;
  });
  return { ...roster, slots };
}

export function computeTeamAverageOverall(
  roster: DraftRoster,
  playerMap: ReadonlyMap<number, PlayerCatalogEntry>,
  startingXiOnly = false,
): number {
  const relevant = startingXiOnly ? roster.slots.slice(0, STARTING_XI_SIZE) : roster.slots;
  const ovrs: number[] = [];
  for (const s of relevant) {
    if (s.playerId === null) continue;
    const p = playerMap.get(s.playerId);
    if (p) ovrs.push(p.overall);
  }
  if (ovrs.length === 0) return 0;
  return Number((ovrs.reduce((sum, v) => sum + v, 0) / ovrs.length).toFixed(1));
}

/**
 * Two-stage tier-first weighted draw without replacement:
 * 1) Roll a rating tier (`75-79` 12%, `80-85` 62%, `86+` 26% with 86-88/89+ sub-split)
 *    among tiers that still have candidates, renormalizing weights.
 * 2) Pick uniformly at random from candidates inside that rolled tier.
 */
function weightedPickWithoutReplacement<T extends { readonly overall: number }>(
  candidates: readonly T[],
  count: number,
  rng: SeededRng,
): T[] {
  const pool = [...candidates];
  const picked: T[] = [];

  while (picked.length < count && pool.length > 0) {
    const low: number[] = [];
    const normal: number[] = [];
    const highMid: number[] = [];
    const highTop: number[] = [];

    for (let i = 0; i < pool.length; i++) {
      const ovr = pool[i]!.overall;
      if (ovr <= DRAFT_TIER_WEIGHTS.low.max) low.push(i);
      else if (ovr <= DRAFT_TIER_WEIGHTS.normal.max) normal.push(i);
      else if (ovr < DRAFT_TIER_WEIGHTS.highUpperSplitMin) highMid.push(i);
      else highTop.push(i);
    }

    const availableTiers: { indices: number[]; weight: number; isHigh?: boolean }[] = [];
    if (low.length > 0) availableTiers.push({ indices: low, weight: DRAFT_TIER_WEIGHTS.low.weight });
    if (normal.length > 0) availableTiers.push({ indices: normal, weight: DRAFT_TIER_WEIGHTS.normal.weight });
    if (highMid.length > 0 || highTop.length > 0) {
      availableTiers.push({
        indices: [...highMid, ...highTop],
        weight: DRAFT_TIER_WEIGHTS.high.weight,
        isHigh: true,
      });
    }

    const totalWeight = availableTiers.reduce((acc, t) => acc + t.weight, 0);
    let r = rng.next() * totalWeight;
    let chosenTier = availableTiers[availableTiers.length - 1]!;
    for (const tier of availableTiers) {
      r -= tier.weight;
      if (r <= 0) {
        chosenTier = tier;
        break;
      }
    }

    let bucket = chosenTier.indices;
    if (chosenTier.isHigh && highMid.length > 0 && highTop.length > 0) {
      bucket = rng.next() < DRAFT_TIER_WEIGHTS.highUpperSplitProb ? highTop : highMid;
    }

    const poolIdx = bucket[Math.floor(rng.next() * bucket.length)]!;
    const [chosen] = pool.splice(poolIdx, 1);
    if (chosen) picked.push(chosen);
  }
  return picked;
}

function shufflePick<T>(items: readonly T[], count: number, rng: SeededRng): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (out.length < count && pool.length > 0) {
    const idx = Math.floor(rng.next() * pool.length);
    const [item] = pool.splice(idx, 1);
    if (item !== undefined) out.push(item);
  }
  return out;
}

export class DraftPoolManager {
  private readonly players: readonly PlayerCatalogEntry[];
  private readonly managers: readonly ManagerEntry[];
  private readonly rng: SeededRng;
  private readonly permanentPicked = new Set<number>();
  private readonly permanentManagers = new Set<number>();
  private readonly reservedByParticipant = new Map<string, Set<number>>();
  private readonly reservedManagersByParticipant = new Map<string, Set<number>>();
  private offerCounter = 0;

  constructor(
    players: readonly PlayerCatalogEntry[],
    managers: readonly ManagerEntry[],
    seed: number,
  ) {
    this.players = players;
    this.managers = managers;
    this.rng = createSeededRng(seed);
  }

  public getPermanentPickedIds(): number[] {
    return [...this.permanentPicked];
  }

  public getReservedSnapshot(): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    for (const [pid, set] of this.reservedByParticipant.entries()) {
      out[pid] = [...set];
    }
    return out;
  }

  public hydrateState(
    permanentPickedIds: readonly number[],
    reservedByParticipant: Record<string, readonly number[]>,
  ): void {
    this.permanentPicked.clear();
    for (const id of permanentPickedIds) this.permanentPicked.add(id);
    this.reservedByParticipant.clear();
    for (const [pid, ids] of Object.entries(reservedByParticipant)) {
      this.reservedByParticipant.set(pid, new Set(ids));
    }
  }

  private getUnavailablePlayerIds(excludeParticipantId?: string): Set<number> {
    const blocked = new Set<number>(this.permanentPicked);
    for (const [pid, set] of this.reservedByParticipant.entries()) {
      if (pid === excludeParticipantId) continue;
      for (const id of set) blocked.add(id);
    }
    return blocked;
  }

  private getUnavailableManagerIds(excludeParticipantId?: string): Set<number> {
    const blocked = new Set<number>(this.permanentManagers);
    for (const [pid, set] of this.reservedManagersByParticipant.entries()) {
      if (pid === excludeParticipantId) continue;
      for (const id of set) blocked.add(id);
    }
    return blocked;
  }

  private nextOfferId(): string {
    this.offerCounter++;
    return `offer_${this.offerCounter}_${Math.floor(this.rng.next() * 1e6)}`;
  }

  public createFormationOffer(): DraftOffer {
    const chosen = shufflePick(FORMATIONS_CATALOG, OFFER_SIZE, this.rng);
    return {
      offerId: this.nextOfferId(),
      kind: 'FORMATION',
      slotIndex: null,
      candidateIds: chosen.map((f) => f.id),
      relaxedFrom: null,
      createdAt: Date.now(),
    };
  }

  public createCaptainOffer(
    participantId: string,
    funMultiplier: FunMultiplier,
    activeParticipantCount: number,
  ): DraftOffer {
    this.releaseOffer(participantId);
    const blocked = this.getUnavailablePlayerIds(participantId);
    const available = this.players.filter((p) => !blocked.has(p.playerId));

    const pool90 = available.filter((p) => p.overall >= 90);
    const pool89 = available.filter((p) => p.overall === 89);
    const pool88 = available.filter((p) => p.overall === 88);
    const poolWild = available.filter((p) => p.overall >= 75 && p.overall <= 87);

    const max90 = activeParticipantCount >= 6 ? 1 : 3;
    const rollWild = this.rng.next();
    const wildCount =
      funMultiplier === 'GUARANTEED_90_PLUS' ? 0 : rollWild < 0.55 ? 0 : rollWild < 0.85 ? 1 : 2;
    const starCount = OFFER_SIZE - wildCount;

    const chosen: PlayerCatalogEntry[] = [];
    const chosenIds = new Set<number>();
    let count90 = 0;
    let relaxedFrom: string | null = null;

    const takeOne = (bucket: readonly PlayerCatalogEntry[]): PlayerCatalogEntry | null => {
      const fresh = bucket.filter((p) => !chosenIds.has(p.playerId));
      if (fresh.length === 0) return null;
      const pick = fresh[Math.floor(this.rng.next() * fresh.length)]!;
      chosenIds.add(pick.playerId);
      chosen.push(pick);
      if (pick.overall >= 90) count90++;
      return pick;
    };

    // Guarantee at least 1 mega-star (90+ preferred, then 89 -> 88 fallback)
    if (takeOne(pool90)) {
      // ok
    } else {
      if (funMultiplier === 'GUARANTEED_90_PLUS') relaxedFrom = '90+';
      if (!takeOne(pool89)) takeOne(pool88);
    }

    // Fill remaining star slots with true superstar variety (90 / 89 / 88) instead of 5x 88
    while (chosen.length < starCount) {
      const r = this.rng.next();
      let picked: PlayerCatalogEntry | null = null;
      if (r < 0.35 && count90 < max90) picked = takeOne(pool90);
      else if (r < 0.65) picked = takeOne(pool89);
      else picked = takeOne(pool88);

      if (!picked) {
        if (count90 < max90) picked = takeOne(pool90);
        if (!picked) picked = takeOne(pool89);
        if (!picked) picked = takeOne(pool88);
      }
      if (!picked) break;
    }

    // Fill occasional 1-2 wildcard slots (mostly 80-87, small 75-79 surprise chance)
    while (chosen.length < OFFER_SIZE && wildCount > 0) {
      const wildLow = poolWild.filter((p) => p.overall <= 79);
      const wildMid = poolWild.filter((p) => p.overall >= 80);
      const picked =
        (this.rng.next() < 0.25 ? takeOne(wildLow) : takeOne(wildMid)) ?? takeOne(poolWild);
      if (!picked) break;
    }

    // Fallback across CAPTAIN_FALLBACK_THRESHOLDS if pools were thin
    for (const threshold of CAPTAIN_FALLBACK_THRESHOLDS) {
      if (chosen.length >= OFFER_SIZE) break;
      const pool = available.filter(
        (p) =>
          p.overall >= threshold &&
          !chosenIds.has(p.playerId) &&
          !(count90 >= max90 && p.overall >= 90),
      );
      if (pool.length === 0) continue;
      if (threshold < 88 && !relaxedFrom && wildCount === 0) relaxedFrom = '88+';
      const fill = weightedPickWithoutReplacement(pool, OFFER_SIZE - chosen.length, this.rng);
      for (const p of fill) {
        chosenIds.add(p.playerId);
        chosen.push(p);
        if (p.overall >= 90) count90++;
      }
    }

    // Final safety fill if capped elites prevented reaching OFFER_SIZE
    if (chosen.length < OFFER_SIZE) {
      const rest = available
        .filter((p) => !chosenIds.has(p.playerId))
        .sort((a, b) => b.overall - a.overall);
      for (const p of rest.slice(0, OFFER_SIZE - chosen.length)) {
        chosenIds.add(p.playerId);
        chosen.push(p);
      }
    }

    // Shuffle so wildcards aren't predictably sitting in the rightmost slot
    for (let i = chosen.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng.next() * (i + 1));
      const tmp = chosen[i]!;
      chosen[i] = chosen[j]!;
      chosen[j] = tmp;
    }

    this.reservedByParticipant.set(participantId, new Set(chosen.map((p) => p.playerId)));
    return {
      offerId: this.nextOfferId(),
      kind: 'CAPTAIN',
      slotIndex: null,
      candidateIds: chosen.map((p) => p.playerId),
      relaxedFrom,
      createdAt: Date.now(),
    };
  }

  public createSlotOffer(
    participantId: string,
    slot: DraftSlotAssignment,
    funMultiplier: FunMultiplier,
  ): DraftOffer {
    this.releaseOffer(participantId);
    const blocked = this.getUnavailablePlayerIds(participantId);
    const baseAvailable = this.players.filter((p) => !blocked.has(p.playerId));

    const minOvr = funMultiplier === 'GOLD_80_PLUS' ? 80 : 75;
    let relaxedFrom: string | null = null;

    const collectWithMinOvr = (ovrFloor: number): PlayerCatalogEntry[] => {
      const src = baseAvailable.filter((p) => p.overall >= ovrFloor);
      const picked = new Map<number, PlayerCatalogEntry>();
      const addFrom = (list: PlayerCatalogEntry[]): void => {
        if (picked.size >= OFFER_SIZE) return;
        const fresh = list.filter((p) => !picked.has(p.playerId));
        for (const c of weightedPickWithoutReplacement(fresh, OFFER_SIZE - picked.size, this.rng)) {
          picked.set(c.playerId, c);
        }
      };

      if (slot.requiredPos !== null) {
        const reqPos = slot.requiredPos;
        const family = POSITION_FAMILY[reqPos] ?? [];
        // 1. Primary exact position
        addFrom(src.filter((p) => p.primaryPos === reqPos));
        // 2. Alternate positions
        if (picked.size < OFFER_SIZE) {
          addFrom(src.filter((p) => p.altPositions.includes(reqPos)));
        }
        // 3. Neighboring position family
        if (picked.size < OFFER_SIZE && family.length > 0) {
          addFrom(
            src.filter(
              (p) => family.includes(p.primaryPos) || p.altPositions.some((a) => family.includes(a)),
            ),
          );
        }
        // 4. Same position group (GK/DEF/MID/FWD)
        if (picked.size < OFFER_SIZE && slot.requiredGroup !== 'ANY') {
          addFrom(src.filter((p) => positionGroupOf(p.primaryPos) === slot.requiredGroup));
        }
      } else if (slot.requiredGroup !== 'ANY') {
        addFrom(src.filter((p) => positionGroupOf(p.primaryPos) === slot.requiredGroup));
        if (picked.size < OFFER_SIZE) {
          addFrom(
            src.filter((p) => p.altPositions.some((a) => positionGroupOf(a) === slot.requiredGroup)),
          );
        }
      } else {
        addFrom(src);
      }

      return [...picked.values()];
    };

    let candidates = collectWithMinOvr(minOvr);
    if (candidates.length < OFFER_SIZE && minOvr > 75) {
      relaxedFrom = `${minOvr}+`;
      const existing = new Set(candidates.map((c) => c.playerId));
      const fallback = collectWithMinOvr(75).filter((c) => !existing.has(c.playerId));
      candidates = [...candidates, ...fallback.slice(0, OFFER_SIZE - candidates.length)];
    }

    // Final global 75+ relaxation if specific position group has <5 players left
    if (candidates.length < OFFER_SIZE) {
      if (!relaxedFrom && slot.requiredGroup !== 'ANY') {
        relaxedFrom = slot.requiredGroup;
      }
      const existing = new Set(candidates.map((c) => c.playerId));
      const rest = baseAvailable.filter((p) => !existing.has(p.playerId));
      candidates = [
        ...candidates,
        ...weightedPickWithoutReplacement(rest, OFFER_SIZE - candidates.length, this.rng),
      ];
    }

    this.reservedByParticipant.set(participantId, new Set(candidates.map((p) => p.playerId)));
    return {
      offerId: this.nextOfferId(),
      kind: 'PLAYER',
      slotIndex: slot.slotIndex,
      candidateIds: candidates.map((p) => p.playerId),
      relaxedFrom,
      createdAt: Date.now(),
    };
  }

  public createManagerOffer(participantId: string): DraftOffer {
    this.releaseOffer(participantId);
    const blocked = this.getUnavailableManagerIds(participantId);
    const available = this.managers.filter((m) => !blocked.has(m.managerId));
    const chosen = shufflePick(available, OFFER_SIZE, this.rng);
    this.reservedManagersByParticipant.set(
      participantId,
      new Set(chosen.map((m) => m.managerId)),
    );
    return {
      offerId: this.nextOfferId(),
      kind: 'MANAGER',
      slotIndex: null,
      candidateIds: chosen.map((m) => m.managerId),
      relaxedFrom: null,
      createdAt: Date.now(),
    };
  }

  public commitPlayerPick(participantId: string, candidateId: number): boolean {
    const reserved = this.reservedByParticipant.get(participantId);
    if (!reserved || !reserved.has(candidateId)) return false;
    if (this.permanentPicked.has(candidateId)) return false;
    this.permanentPicked.add(candidateId);
    // Immediately return the other 4 reserved cards to the shared pool!
    this.reservedByParticipant.delete(participantId);
    return true;
  }

  public commitManagerPick(participantId: string, managerId: number): boolean {
    const reserved = this.reservedManagersByParticipant.get(participantId);
    if (!reserved || !reserved.has(managerId)) return false;
    if (this.permanentManagers.has(managerId)) return false;
    this.permanentManagers.add(managerId);
    this.reservedManagersByParticipant.delete(participantId);
    return true;
  }

  public releaseOffer(participantId: string): void {
    this.reservedByParticipant.delete(participantId);
    this.reservedManagersByParticipant.delete(participantId);
  }

  public releaseParticipant(participantId: string, pickedPlayerIds: readonly number[], managerId: number | null): void {
    this.releaseOffer(participantId);
    for (const id of pickedPlayerIds) this.permanentPicked.delete(id);
    if (managerId !== null) this.permanentManagers.delete(managerId);
  }

  public commitTradeSwap(): void {
    // Both traded players stay inside `permanentPicked` (zero duplicate leaks)
  }

  public reset(): void {
    this.permanentPicked.clear();
    this.permanentManagers.clear();
    this.reservedByParticipant.clear();
    this.reservedManagersByParticipant.clear();
    this.offerCounter = 0;
  }
}
