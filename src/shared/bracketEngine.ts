import { createSeededRng } from './draftEngine';
import type {
  BracketMatch,
  GameMode,
  HeadToHeadRecord,
  HistoryEntry,
  OpdErrorCode,
  TournamentState,
} from './types';

function makeMatch(partial: Partial<BracketMatch> & Pick<BracketMatch, 'id' | 'round' | 'slot'>): BracketMatch {
  return {
    participantAId: null,
    participantBId: null,
    scoreA: null,
    scoreB: null,
    penA: null,
    penB: null,
    winnerId: null,
    loserId: null,
    status: 'WAITING',
    nextWinMatchId: null,
    nextWinSide: null,
    nextLoseMatchId: null,
    nextLoseSide: null,
    ...partial,
  };
}

function deterministicShuffle(ids: readonly string[], seed: number): string[] {
  const rng = createSeededRng(seed ^ 0x2f19);
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Generates a single-elimination bracket for 2-8 participants (or 1v1 Friendly).
 * - 3rd place match is ONLY active when `enableThirdPlace && N >= 4`.
 * - When `enableThirdPlace` is active, FINAL remains `LOCKED_FOR_THIRD_PLACE`
 *   until `THIRD_PLACE` completes.
 * - Deterministic BYEs for N in {3, 5, 6, 7}; BYE matches are never playable and
 *   excluded from W/D/L history statistics.
 */
export function generateBracket(
  participantIds: readonly string[],
  gameMode: GameMode,
  enableThirdPlace: boolean,
  seed: number,
): TournamentState {
  const n = participantIds.length;
  if (n < 2 || n > 8) {
    throw new Error(`Bracket requires 2..8 participants, got ${n}.`);
  }

  const seeded = deterministicShuffle(participantIds, seed);

  if (gameMode === 'FRIENDLY_1V1' || n === 2) {
    return {
      gameMode,
      enableThirdPlace: false,
      matches: [
        makeMatch({
          id: gameMode === 'FRIENDLY_1V1' ? 'FRIENDLY_1' : 'FINAL',
          round: gameMode === 'FRIENDLY_1V1' ? 'FRIENDLY' : 'FINAL',
          slot: 0,
          participantAId: seeded[0] ?? null,
          participantBId: seeded[1] ?? null,
          status: 'READY',
        }),
      ],
      championId: null,
      runnerUpId: null,
      thirdPlaceId: null,
    };
  }

  const useThirdPlace = enableThirdPlace && n >= 4;
  const matches: BracketMatch[] = [];

  if (n === 3) {
    // 1 SF + 1 BYE -> FINAL (no 3rd place match possible)
    matches.push(
      makeMatch({
        id: 'SF1',
        round: 'SF',
        slot: 0,
        participantAId: seeded[0] ?? null,
        participantBId: seeded[1] ?? null,
        status: 'READY',
        nextWinMatchId: 'FINAL',
        nextWinSide: 'A',
      }),
      makeMatch({
        id: 'SF2',
        round: 'SF',
        slot: 1,
        participantAId: seeded[2] ?? null,
        participantBId: null,
        winnerId: seeded[2] ?? null,
        status: 'BYE',
        nextWinMatchId: 'FINAL',
        nextWinSide: 'B',
      }),
      makeMatch({
        id: 'FINAL',
        round: 'FINAL',
        slot: 0,
        participantAId: null,
        participantBId: seeded[2] ?? null,
        status: 'WAITING',
      }),
    );
  } else if (n === 4) {
    matches.push(
      makeMatch({
        id: 'SF1',
        round: 'SF',
        slot: 0,
        participantAId: seeded[0] ?? null,
        participantBId: seeded[3] ?? null,
        status: 'READY',
        nextWinMatchId: 'FINAL',
        nextWinSide: 'A',
        nextLoseMatchId: useThirdPlace ? 'THIRD_PLACE' : null,
        nextLoseSide: useThirdPlace ? 'A' : null,
      }),
      makeMatch({
        id: 'SF2',
        round: 'SF',
        slot: 1,
        participantAId: seeded[1] ?? null,
        participantBId: seeded[2] ?? null,
        status: 'READY',
        nextWinMatchId: 'FINAL',
        nextWinSide: 'B',
        nextLoseMatchId: useThirdPlace ? 'THIRD_PLACE' : null,
        nextLoseSide: useThirdPlace ? 'B' : null,
      }),
    );
    if (useThirdPlace) {
      matches.push(
        makeMatch({ id: 'THIRD_PLACE', round: 'THIRD_PLACE', slot: 0, status: 'WAITING' }),
      );
    }
    matches.push(makeMatch({ id: 'FINAL', round: 'FINAL', slot: 0, status: 'WAITING' }));
  } else {
    // 5..8 participants -> 8-slot bracket with standard bye slots (8 - N byes)
    const byeSlots: (string | null)[] = new Array<string | null>(8).fill(null);
    // Seed order minimizes consecutive BYEs across bracket halves
    const pairOrder: readonly [number, number][] = [
      [0, 1],
      [4, 5],
      [2, 3],
      [6, 7],
    ];
    // Place first slot of each QF first, then second slot
    let idx = 0;
    for (const [a] of pairOrder) {
      if (idx < n) byeSlots[a] = seeded[idx++] ?? null;
    }
    for (const [, b] of pairOrder) {
      if (idx < n) byeSlots[b] = seeded[idx++] ?? null;
    }

    const qfDefs: readonly { id: string; slot: number; a: number; b: number; sfId: string; sfSide: 'A' | 'B' }[] = [
      { id: 'QF1', slot: 0, a: 0, b: 1, sfId: 'SF1', sfSide: 'A' },
      { id: 'QF2', slot: 1, a: 2, b: 3, sfId: 'SF1', sfSide: 'B' },
      { id: 'QF3', slot: 2, a: 4, b: 5, sfId: 'SF2', sfSide: 'A' },
      { id: 'QF4', slot: 3, a: 6, b: 7, sfId: 'SF2', sfSide: 'B' },
    ];

    for (const qf of qfDefs) {
      const pA = byeSlots[qf.a] ?? null;
      const pB = byeSlots[qf.b] ?? null;
      const isBye = (pA !== null && pB === null) || (pA === null && pB !== null);
      matches.push(
        makeMatch({
          id: qf.id,
          round: 'QF',
          slot: qf.slot,
          participantAId: pA,
          participantBId: pB,
          winnerId: isBye ? (pA ?? pB) : null,
          status: isBye ? 'BYE' : 'READY',
          nextWinMatchId: qf.sfId,
          nextWinSide: qf.sfSide,
        }),
      );
    }

    matches.push(
      makeMatch({
        id: 'SF1',
        round: 'SF',
        slot: 0,
        nextWinMatchId: 'FINAL',
        nextWinSide: 'A',
        nextLoseMatchId: useThirdPlace ? 'THIRD_PLACE' : null,
        nextLoseSide: useThirdPlace ? 'A' : null,
      }),
      makeMatch({
        id: 'SF2',
        round: 'SF',
        slot: 1,
        nextWinMatchId: 'FINAL',
        nextWinSide: 'B',
        nextLoseMatchId: useThirdPlace ? 'THIRD_PLACE' : null,
        nextLoseSide: useThirdPlace ? 'B' : null,
      }),
    );
    if (useThirdPlace) {
      matches.push(
        makeMatch({ id: 'THIRD_PLACE', round: 'THIRD_PLACE', slot: 0, status: 'WAITING' }),
      );
    }
    matches.push(makeMatch({ id: 'FINAL', round: 'FINAL', slot: 0, status: 'WAITING' }));
  }

  return reconcileBracket({
    gameMode,
    enableThirdPlace: useThirdPlace,
    matches,
    championId: null,
    runnerUpId: null,
    thirdPlaceId: null,
  });
}

function reconcileBracket(state: TournamentState): TournamentState {
  type MutableMatch = { -readonly [K in keyof BracketMatch]: BracketMatch[K] };
  const byId = new Map<string, MutableMatch>(state.matches.map((m) => [m.id, { ...m }]));

  // Propagate completed / BYE winners and losers forward
  for (const m of byId.values()) {
    if (m.status !== 'DONE' && m.status !== 'BYE') continue;
    if (m.winnerId && m.nextWinMatchId && m.nextWinSide) {
      const next = byId.get(m.nextWinMatchId);
      if (next) {
        if (m.nextWinSide === 'A') next.participantAId = m.winnerId;
        else next.participantBId = m.winnerId;
      }
    }
    if (m.status === 'DONE' && m.loserId && m.nextLoseMatchId && m.nextLoseSide) {
      const next = byId.get(m.nextLoseMatchId);
      if (next) {
        if (m.nextLoseSide === 'A') next.participantAId = m.loserId;
        else next.participantBId = m.loserId;
      }
    }
  }

  const thirdPlace = byId.get('THIRD_PLACE');

  // Update readiness statuses including strict THIRD_PLACE -> FINAL lock
  for (const m of byId.values()) {
    if (m.status === 'DONE' || m.status === 'BYE') continue;
    const hasBoth = m.participantAId !== null && m.participantBId !== null;
    if (!hasBoth) {
      m.status = 'WAITING';
      continue;
    }
    if (m.round === 'FINAL' && state.enableThirdPlace && thirdPlace && thirdPlace.status !== 'DONE') {
      m.status = 'LOCKED_FOR_THIRD_PLACE';
      continue;
    }
    m.status = 'READY';
  }

  const finalMatch = byId.get('FINAL') ?? byId.get('FRIENDLY_1');
  const championId = finalMatch?.status === 'DONE' ? finalMatch.winnerId : null;
  const runnerUpId = finalMatch?.status === 'DONE' ? finalMatch.loserId : null;
  const thirdPlaceId = thirdPlace?.status === 'DONE' ? thirdPlace.winnerId : null;

  return {
    ...state,
    matches: state.matches.map((m) => byId.get(m.id) ?? m),
    championId,
    runnerUpId,
    thirdPlaceId,
  };
}

function validateAndResolveScore(
  match: BracketMatch,
  scoreA: number,
  scoreB: number,
  penA: number | null,
  penB: number | null,
):
  | { ok: true; winnerId: string | null; loserId: string | null }
  | { ok: false; code: OpdErrorCode; message: string } {
  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0) {
    return { ok: false, code: 'INVALID_SCORE', message: 'Scores must be non-negative integers.' };
  }
  if (!match.participantAId || !match.participantBId) {
    return { ok: false, code: 'INVALID_STATE', message: 'Both players are not assigned yet.' };
  }

  if (scoreA > scoreB) {
    return { ok: true, winnerId: match.participantAId, loserId: match.participantBId };
  }
  if (scoreB > scoreA) {
    return { ok: true, winnerId: match.participantBId, loserId: match.participantAId };
  }

  // Draws are allowed ONLY in 1v1 Friendly
  if (match.round === 'FRIENDLY') {
    return { ok: true, winnerId: null, loserId: null };
  }

  // Knockout draw requires penalty shootout winner
  if (
    penA === null ||
    penB === null ||
    !Number.isInteger(penA) ||
    !Number.isInteger(penB) ||
    penA < 0 ||
    penB < 0 ||
    penA === penB
  ) {
    return {
      ok: false,
      code: 'INVALID_SCORE',
      message: 'Knockout draws require valid unequal penalty scores.',
    };
  }
  return penA > penB
    ? { ok: true, winnerId: match.participantAId, loserId: match.participantBId }
    : { ok: true, winnerId: match.participantBId, loserId: match.participantAId };
}

export function submitMatchScore(
  state: TournamentState,
  matchId: string,
  scoreA: number,
  scoreB: number,
  penA: number | null = null,
  penB: number | null = null,
): { ok: true; state: TournamentState } | { ok: false; code: OpdErrorCode; message: string } {
  const match = state.matches.find((m) => m.id === matchId);
  if (!match) return { ok: false, code: 'INVALID_STATE', message: 'Match not found.' };
  if (match.status === 'LOCKED_FOR_THIRD_PLACE') {
    return {
      ok: false,
      code: 'INVALID_STATE',
      message: 'Final is locked until the 3rd Place match is completed.',
    };
  }
  if (match.status !== 'READY') {
    return { ok: false, code: 'INVALID_STATE', message: 'Match is not ready for scoring.' };
  }

  const resolved = validateAndResolveScore(match, scoreA, scoreB, penA, penB);
  if (!resolved.ok) return resolved;

  const updatedMatches = state.matches.map((m) =>
    m.id === matchId
      ? {
          ...m,
          scoreA,
          scoreB,
          penA: scoreA === scoreB ? penA : null,
          penB: scoreA === scoreB ? penB : null,
          winnerId: resolved.winnerId,
          loserId: resolved.loserId,
          status: 'DONE' as const,
        }
      : m,
  );

  return { ok: true, state: reconcileBracket({ ...state, matches: updatedMatches }) };
}

export function editMatchScore(
  state: TournamentState,
  matchId: string,
  scoreA: number,
  scoreB: number,
  penA: number | null = null,
  penB: number | null = null,
): { ok: true; state: TournamentState } | { ok: false; code: OpdErrorCode; message: string } {
  const match = state.matches.find((m) => m.id === matchId);
  if (!match || match.status !== 'DONE') {
    return { ok: false, code: 'INVALID_STATE', message: 'Only completed matches can be edited.' };
  }

  // Block editing if any downstream dependent match has already been completed
  const nextWin = match.nextWinMatchId ? state.matches.find((m) => m.id === match.nextWinMatchId) : null;
  const nextLose = match.nextLoseMatchId
    ? state.matches.find((m) => m.id === match.nextLoseMatchId)
    : null;
  if (nextWin?.status === 'DONE' || nextLose?.status === 'DONE') {
    return {
      ok: false,
      code: 'INVALID_STATE',
      message: 'Cannot edit score after a downstream match has completed.',
    };
  }

  const resolved = validateAndResolveScore(match, scoreA, scoreB, penA, penB);
  if (!resolved.ok) return resolved;

  const updatedMatches = state.matches.map((m) =>
    m.id === matchId
      ? {
          ...m,
          scoreA,
          scoreB,
          penA: scoreA === scoreB ? penA : null,
          penB: scoreA === scoreB ? penB : null,
          winnerId: resolved.winnerId,
          loserId: resolved.loserId,
        }
      : m,
  );

  return { ok: true, state: reconcileBracket({ ...state, matches: updatedMatches }) };
}

export function isTournamentFinished(state: TournamentState): boolean {
  const finalMatch = state.matches.find((m) => m.round === 'FINAL' || m.round === 'FRIENDLY');
  return finalMatch?.status === 'DONE';
}

/**
 * Computes head-to-head W/D/L records from history, strictly excluding BYE matches.
 */
export function computeHeadToHead(
  entries: readonly HistoryEntry[],
  selfName: string,
): HeadToHeadRecord[] {
  const map = new Map<string, HeadToHeadRecord>();
  const norm = (s: string): string => s.trim().toLowerCase();
  const selfKey = norm(selfName);

  for (const entry of entries) {
    const byId = new Map(entry.participants.map((p) => [p.id, p]));
    for (const m of entry.tournament.matches) {
      if (m.status !== 'DONE' || !m.participantAId || !m.participantBId) continue;
      if (m.scoreA === null || m.scoreB === null) continue;
      const pA = byId.get(m.participantAId);
      const pB = byId.get(m.participantBId);
      if (!pA || !pB) continue;

      const isA = norm(pA.name) === selfKey;
      const isB = norm(pB.name) === selfKey;
      if (!isA && !isB) continue;

      const opp = isA ? pB : pA;
      const gf = isA ? m.scoreA : m.scoreB;
      const ga = isA ? m.scoreB : m.scoreA;
      const won = m.winnerId === (isA ? pA.id : pB.id);
      const draw = m.winnerId === null;

      const key = norm(opp.name);
      const prev = map.get(key) ?? {
        opponentId: opp.id,
        opponentName: opp.name,
        wins: 0,
        draws: 0,
        losses: 0,
        goalsFor: 0,
        goalsAgainst: 0,
      };
      map.set(key, {
        ...prev,
        wins: prev.wins + (won ? 1 : 0),
        draws: prev.draws + (draw ? 1 : 0),
        losses: prev.losses + (!won && !draw ? 1 : 0),
        goalsFor: prev.goalsFor + gf,
        goalsAgainst: prev.goalsAgainst + ga,
      });
    }
  }

  return [...map.values()].sort((a, b) => b.wins - a.wins || a.opponentName.localeCompare(b.opponentName));
}
