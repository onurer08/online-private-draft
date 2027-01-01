import { STARTING_XI_SIZE } from './constants';
import { createSeededRng } from './draftEngine';
import type {
  OpdErrorCode,
  Participant,
  PlayerCatalogEntry,
  TradeResolutionItem,
  TradeSelectionStep,
  TradeState,
  TradeStepDraft,
  TradeSubmission,
} from './types';

export function createBlindTradeState(
  totalRounds: 1 | 2 | 3,
  lockCount: 1 | 2 | 3,
  currentRound = 1,
  previousCompleted: TradeState['completedTrades'] = [],
): TradeState {
  return {
    subPhase: 'SELECTING',
    selectionStep: 'TARGET',
    stepSubmittedParticipantIds: [],
    currentRound,
    totalRounds,
    lockCount,
    submittedParticipantIds: [],
    revealedTargets: [],
    revealedResults: [],
    completedTrades: previousCompleted,
  };
}

export function validateTradeStep(
  actor: Participant,
  step: TradeSelectionStep,
  playerId: number,
  targetParticipantId: string | undefined,
  existingDraft: TradeStepDraft | undefined,
  allParticipants: readonly Participant[],
): { ok: true } | { ok: false; code: OpdErrorCode; message: string } {
  const actorIds = new Set(
    actor.roster.slots.map((s) => s.playerId).filter((id): id is number => id !== null),
  );

  if (step === 'TARGET') {
    if (!targetParticipantId || targetParticipantId === actor.id) {
      return { ok: false, code: 'INVALID_STATE', message: 'Select a valid opponent.' };
    }
    const target = allParticipants.find((p) => p.id === targetParticipantId);
    if (!target) {
      return { ok: false, code: 'PLAYER_UNAVAILABLE', message: 'Target opponent not found.' };
    }
    const targetIds = new Set(
      target.roster.slots.map((s) => s.playerId).filter((id): id is number => id !== null),
    );
    if (!targetIds.has(playerId)) {
      return { ok: false, code: 'PLAYER_UNAVAILABLE', message: 'Target player is not in opponent squad.' };
    }
    return { ok: true };
  }

  if (step === 'PROTECT') {
    if (!actorIds.has(playerId)) {
      return { ok: false, code: 'PLAYER_UNAVAILABLE', message: 'Protected player is not in your squad.' };
    }
    return { ok: true };
  }

  // UNWANTED
  if (!actorIds.has(playerId)) {
    return { ok: false, code: 'PLAYER_UNAVAILABLE', message: 'Unwanted player is not in your squad.' };
  }
  if (existingDraft?.protectedPlayerId === playerId) {
    return { ok: false, code: 'PLAYER_LOCKED', message: 'Unwanted player cannot also be protected.' };
  }
  if (!existingDraft?.targetParticipantId || !existingDraft?.targetPlayerId || !existingDraft?.protectedPlayerId) {
    return { ok: false, code: 'INVALID_STATE', message: 'Previous trade steps are incomplete.' };
  }
  return { ok: true };
}

export function validateTradeSubmission(
  actor: Participant,
  submission: TradeSubmission,
  allParticipants: readonly Participant[],
  lockCount: 1 | 2 | 3,
): { ok: true } | { ok: false; code: OpdErrorCode; message: string } {
  const actorIds = new Set(
    actor.roster.slots.map((s) => s.playerId).filter((id): id is number => id !== null),
  );
  const uniqueProtected = [...new Set(submission.protectedPlayerIds)];

  if (uniqueProtected.length < 1 || uniqueProtected.length > lockCount) {
    return {
      ok: false,
      code: 'PLAYER_LOCKED',
      message: `Select between 1 and ${lockCount} player(s) to protect.`,
    };
  }
  for (const pid of uniqueProtected) {
    if (!actorIds.has(pid)) {
      return {
        ok: false,
        code: 'PLAYER_UNAVAILABLE',
        message: 'Protected player is not in your squad.',
      };
    }
  }

  if (!actorIds.has(submission.unwantedPlayerId)) {
    return {
      ok: false,
      code: 'PLAYER_UNAVAILABLE',
      message: 'Unwanted player is not in your squad.',
    };
  }
  if (uniqueProtected.includes(submission.unwantedPlayerId)) {
    return {
      ok: false,
      code: 'PLAYER_LOCKED',
      message: 'Unwanted player cannot also be protected.',
    };
  }

  if (submission.targetParticipantId === actor.id) {
    return { ok: false, code: 'INVALID_STATE', message: 'Cannot target your own squad.' };
  }
  const target = allParticipants.find((p) => p.id === submission.targetParticipantId);
  if (!target) {
    return { ok: false, code: 'PLAYER_UNAVAILABLE', message: 'Target opponent not found.' };
  }
  const targetIds = new Set(
    target.roster.slots.map((s) => s.playerId).filter((id): id is number => id !== null),
  );
  if (!targetIds.has(submission.targetPlayerId)) {
    return {
      ok: false,
      code: 'PLAYER_UNAVAILABLE',
      message: 'Target player is not in opponent squad.',
    };
  }

  return { ok: true };
}

export function buildRevealedTargets(
  submissions: ReadonlyMap<string, TradeSubmission>,
): TradeState['revealedTargets'] {
  const out: {
    participantId: string;
    targetParticipantId: string;
    targetPlayerId: number;
  }[] = [];
  for (const [participantId, sub] of submissions.entries()) {
    out.push({
      participantId,
      targetParticipantId: sub.targetParticipantId,
      targetPlayerId: sub.targetPlayerId,
    });
  }
  return out;
}

function swapPlayerInRoster(
  participant: Participant,
  outPlayerId: number,
  inPlayerId: number,
): Participant {
  const idx = participant.roster.slots.findIndex((s) => s.playerId === outPlayerId);
  if (idx === -1) return participant;
  return {
    ...participant,
    roster: {
      ...participant.roster,
      slots: participant.roster.slots.map((s, i) => (i === idx ? { ...s, playerId: inPlayerId } : s)),
    },
  };
}

function resolveCaptainAfterTrade(
  participant: Participant,
  playerMap: ReadonlyMap<number, PlayerCatalogEntry>,
): Participant {
  const xiIds = participant.roster.slots
    .slice(0, STARTING_XI_SIZE)
    .map((s) => s.playerId)
    .filter((id): id is number => id !== null);
  const allIds = participant.roster.slots
    .map((s) => s.playerId)
    .filter((id): id is number => id !== null);

  if (
    participant.roster.captainPlayerId !== null &&
    allIds.includes(participant.roster.captainPlayerId)
  ) {
    return participant;
  }

  const pool = xiIds.length > 0 ? xiIds : allIds;
  const best = pool
    .map((id) => ({ id, ovr: playerMap.get(id)?.overall ?? 0 }))
    .sort((a, b) => b.ovr - a.ovr)[0];

  return {
    ...participant,
    roster: {
      ...participant.roster,
      captainPlayerId: best?.id ?? null,
    },
  };
}

/**
 * Resolves a blind PES 2018-style trade round while strictly keeping EXACTLY 23 unique
 * players per squad and zero duplicates across participants.
 */
export function resolveBlindTradeRound(
  participants: readonly Participant[],
  submissions: ReadonlyMap<string, TradeSubmission>,
  playerMap: ReadonlyMap<number, PlayerCatalogEntry>,
  roundNumber: number,
  seed: number,
): {
  participants: Participant[];
  results: TradeResolutionItem[];
  completedTrades: TradeState['completedTrades'];
} {
  const byId = new Map<string, Participant>(participants.map((p) => [p.id, p]));
  const protectedMap = new Map<string, Set<number>>();
  for (const [id, sub] of submissions.entries()) {
    protectedMap.set(id, new Set(sub.protectedPlayerIds));
  }

  const movedPlayerIds = new Set<number>();
  const resultsByStealer = new Map<string, TradeResolutionItem>();
  const completedTrades: {
    round: number;
    fromParticipantId: string;
    toParticipantId: string;
    givenPlayerId: number;
    takenPlayerId: number;
  }[] = [];

  const isBlockedByVictim = (victimId: string, targetPlayerId: number): boolean =>
    protectedMap.get(victimId)?.has(targetPlayerId) ?? false;

  const participantIds = [...submissions.keys()];

  // 1) Process mutual unprotected pairs first (direct swap: A.target <-> B.target)
  const paired = new Set<string>();
  for (const aId of participantIds) {
    if (paired.has(aId)) continue;
    const subA = submissions.get(aId);
    if (!subA) continue;
    const bId = subA.targetParticipantId;
    const subB = submissions.get(bId);
    if (!subB || subB.targetParticipantId !== aId || paired.has(bId)) continue;

    const aBlocked = isBlockedByVictim(bId, subA.targetPlayerId);
    const bBlocked = isBlockedByVictim(aId, subB.targetPlayerId);
    const victimProtB = [...(protectedMap.get(bId) ?? [])];
    const victimProtA = [...(protectedMap.get(aId) ?? [])];

    if (!aBlocked && !bBlocked) {
      const pA = byId.get(aId)!;
      const pB = byId.get(bId)!;
      byId.set(aId, swapPlayerInRoster(pA, subB.targetPlayerId, subA.targetPlayerId));
      byId.set(bId, swapPlayerInRoster(pB, subA.targetPlayerId, subB.targetPlayerId));
      movedPlayerIds.add(subA.targetPlayerId);
      movedPlayerIds.add(subB.targetPlayerId);

      resultsByStealer.set(aId, {
        stealerId: aId,
        victimId: bId,
        targetPlayerId: subA.targetPlayerId,
        protectedByVictimIds: victimProtB,
        status: 'STOLEN',
        sentBackPlayerId: subB.targetPlayerId,
        swapMode: 'MUTUAL',
      });
      resultsByStealer.set(bId, {
        stealerId: bId,
        victimId: aId,
        targetPlayerId: subB.targetPlayerId,
        protectedByVictimIds: victimProtA,
        status: 'STOLEN',
        sentBackPlayerId: subA.targetPlayerId,
        swapMode: 'MUTUAL',
      });
      completedTrades.push(
        {
          round: roundNumber,
          fromParticipantId: aId,
          toParticipantId: bId,
          givenPlayerId: subB.targetPlayerId,
          takenPlayerId: subA.targetPlayerId,
        },
        {
          round: roundNumber,
          fromParticipantId: bId,
          toParticipantId: aId,
          givenPlayerId: subA.targetPlayerId,
          takenPlayerId: subB.targetPlayerId,
        },
      );
      paired.add(aId);
      paired.add(bId);
    } else if (aBlocked && bBlocked) {
      resultsByStealer.set(aId, {
        stealerId: aId,
        victimId: bId,
        targetPlayerId: subA.targetPlayerId,
        protectedByVictimIds: victimProtB,
        status: 'BLOCKED',
        sentBackPlayerId: null,
        swapMode: 'NONE',
      });
      resultsByStealer.set(bId, {
        stealerId: bId,
        victimId: aId,
        targetPlayerId: subB.targetPlayerId,
        protectedByVictimIds: victimProtA,
        status: 'BLOCKED',
        sentBackPlayerId: null,
        swapMode: 'NONE',
      });
      paired.add(aId);
      paired.add(bId);
    }
  }

  // 2) Process remaining steals deterministically in seeded order (stealer.unwanted <-> victim.target)
  const rng = createSeededRng(seed ^ (roundNumber * 0x9e37));
  const remaining = participantIds
    .filter((id) => !resultsByStealer.has(id))
    .map((id) => ({ id, tie: rng.next() }))
    .sort((a, b) => a.tie - b.tie)
    .map((x) => x.id);

  for (const stealerId of remaining) {
    const sub = submissions.get(stealerId)!;
    const victimId = sub.targetParticipantId;
    const victimProt = [...(protectedMap.get(victimId) ?? [])];

    const blocked =
      isBlockedByVictim(victimId, sub.targetPlayerId) ||
      movedPlayerIds.has(sub.targetPlayerId) ||
      movedPlayerIds.has(sub.unwantedPlayerId);

    if (blocked) {
      resultsByStealer.set(stealerId, {
        stealerId,
        victimId,
        targetPlayerId: sub.targetPlayerId,
        protectedByVictimIds: victimProt,
        status: 'BLOCKED',
        sentBackPlayerId: null,
        swapMode: 'NONE',
      });
      continue;
    }

    const pStealer = byId.get(stealerId)!;
    const pVictim = byId.get(victimId)!;
    byId.set(stealerId, swapPlayerInRoster(pStealer, sub.unwantedPlayerId, sub.targetPlayerId));
    byId.set(victimId, swapPlayerInRoster(pVictim, sub.targetPlayerId, sub.unwantedPlayerId));
    movedPlayerIds.add(sub.targetPlayerId);
    movedPlayerIds.add(sub.unwantedPlayerId);

    resultsByStealer.set(stealerId, {
      stealerId,
      victimId,
      targetPlayerId: sub.targetPlayerId,
      protectedByVictimIds: victimProt,
      status: 'STOLEN',
      sentBackPlayerId: sub.unwantedPlayerId,
      swapMode: 'UNWANTED',
    });
    completedTrades.push({
      round: roundNumber,
      fromParticipantId: stealerId,
      toParticipantId: victimId,
      givenPlayerId: sub.unwantedPlayerId,
      takenPlayerId: sub.targetPlayerId,
    });
  }

  const nextParticipants = participants.map((p) =>
    resolveCaptainAfterTrade(byId.get(p.id) ?? p, playerMap),
  );
  const results = participantIds
    .map((id) => resultsByStealer.get(id))
    .filter((x): x is TradeResolutionItem => Boolean(x));

  return { participants: nextParticipants, results, completedTrades };
}
