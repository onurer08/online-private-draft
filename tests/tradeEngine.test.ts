import { describe, expect, it } from 'vitest';
import { applyFormationToRoster, createEmptyRoster } from '../src/shared/draftEngine';
import {
  buildRevealedTargets,
  createBlindTradeState,
  resolveBlindTradeRound,
  validateTradeStep,
  validateTradeSubmission,
} from '../src/shared/tradeEngine';
import type { Participant, PlayerCatalogEntry, TradeSubmission } from '../src/shared/types';

function makePlayer(id: number, overall: number, pos = 25): PlayerCatalogEntry {
  return {
    playerId: id,
    name: `P${id}`,
    shortName: `P${id}`,
    fromTeamId: 1,
    leagueId: 13,
    nationalityId: 14,
    overall,
    primaryPos: pos,
    altPositions: [],
    jerseyNumber: 9,
    age: 24,
    stats: { pac: 80, sho: 80, pas: 80, dri: 80, def: 60, phy: 75, isGk: pos === 0 },
    portraitUrl: '',
    flagUrl: null,
  };
}

function makeParticipant(id: string, playerIds: number[], captainId: number): Participant {
  const base = applyFormationToRoster(createEmptyRoster(), 8);
  const slots = base.slots.map((s, i) => ({ ...s, playerId: playerIds[i] ?? null }));
  return {
    id,
    peerId: id,
    name: id,
    isHost: id === 'p1',
    connected: true,
    remoteOnly: false,
    hasBaseSquad: true,
    clubId: id === 'p1' ? 325 : id === 'p2' ? 243 : 241,
    joinedOrder: 0,
    roster: { ...base, slots, captainPlayerId: captainId, isReady: true },
    pickedCount: 23,
    syncStatus: 'PENDING',
    syncProgress: 0,
    activeOffer: null,
  };
}

function squadIdsOf(p: Participant): number[] {
  return p.roster.slots.map((s) => s.playerId!).filter(Boolean);
}

describe('blind PES 2018-style tradeEngine', () => {
  const p1Ids = Array.from({ length: 23 }, (_, i) => 100 + i); // 100=Messi(91), 101=88, 122=75
  const p2Ids = Array.from({ length: 23 }, (_, i) => 200 + i); // 200=Vini(90), 201=87, 222=75
  const p3Ids = Array.from({ length: 23 }, (_, i) => 300 + i); // 300=Mbappe(91), 322=75
  const pMap = new Map<number, PlayerCatalogEntry>();
  for (const id of p1Ids) pMap.set(id, makePlayer(id, id === 100 ? 91 : id === 101 ? 88 : 75));
  for (const id of p2Ids) pMap.set(id, makePlayer(id, id === 200 ? 90 : id === 201 ? 87 : 75));
  for (const id of p3Ids) pMap.set(id, makePlayer(id, id === 300 ? 91 : 75));

  it('rejects unwanted player that is also protected', () => {
    const p1 = makeParticipant('p1', p1Ids, 100);
    const p2 = makeParticipant('p2', p2Ids, 200);
    const res = validateTradeSubmission(
      p1,
      { protectedPlayerIds: [100], targetParticipantId: 'p2', targetPlayerId: 200, unwantedPlayerId: 100 },
      [p1, p2],
      1,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('PLAYER_LOCKED');
  });

  it('executes mutual direct swap when both targets are unprotected and promotes departed captains', () => {
    const p1 = makeParticipant('p1', p1Ids, 100);
    const p2 = makeParticipant('p2', p2Ids, 200);
    const subs = new Map<string, TradeSubmission>([
      ['p1', { protectedPlayerIds: [105], targetParticipantId: 'p2', targetPlayerId: 200, unwantedPlayerId: 122 }],
      ['p2', { protectedPlayerIds: [205], targetParticipantId: 'p1', targetPlayerId: 100, unwantedPlayerId: 222 }],
    ]);

    const targets = buildRevealedTargets(subs);
    expect(targets).toHaveLength(2);

    const out = resolveBlindTradeRound([p1, p2], subs, pMap, 1, 42);
    const np1 = out.participants.find((p) => p.id === 'p1')!;
    const np2 = out.participants.find((p) => p.id === 'p2')!;

    expect(squadIdsOf(np1)).toHaveLength(23);
    expect(squadIdsOf(np2)).toHaveLength(23);
    expect(squadIdsOf(np1)).toContain(200);
    expect(squadIdsOf(np2)).toContain(100);
    expect(out.results.every((r) => r.swapMode === 'MUTUAL' && r.status === 'STOLEN')).toBe(true);
    // Unprotected departing captains automatically promote highest remaining player (101 for p1? wait p1 got 200(90) which is in XI!)
    expect(np1.roster.captainPlayerId).toBe(200);
    expect(np2.roster.captainPlayerId).toBe(100);
  });

  it('steals target and sends unwanted player when only one side protected correctly', () => {
    const p1 = makeParticipant('p1', p1Ids, 100);
    const p2 = makeParticipant('p2', p2Ids, 200);
    // p1 protects 100 (Messi), targets 200 (Vini); p2 wrongly protects 205, targets 100 (Messi)
    const subs = new Map<string, TradeSubmission>([
      ['p1', { protectedPlayerIds: [100], targetParticipantId: 'p2', targetPlayerId: 200, unwantedPlayerId: 122 }],
      ['p2', { protectedPlayerIds: [205], targetParticipantId: 'p1', targetPlayerId: 100, unwantedPlayerId: 222 }],
    ]);
    const out = resolveBlindTradeRound([p1, p2], subs, pMap, 1, 7);
    const np1 = out.participants.find((p) => p.id === 'p1')!;
    const np2 = out.participants.find((p) => p.id === 'p2')!;

    expect(squadIdsOf(np1)).toContain(100); // Messi stayed
    expect(squadIdsOf(np1)).toContain(200); // Vini stolen!
    expect(squadIdsOf(np1)).not.toContain(122); // Unwanted sent away
    expect(squadIdsOf(np2)).toContain(122); // Received p1's unwanted
    expect(squadIdsOf(np1)).toHaveLength(23);
    expect(squadIdsOf(np2)).toHaveLength(23);

    const r1 = out.results.find((r) => r.stealerId === 'p1')!;
    const r2 = out.results.find((r) => r.stealerId === 'p2')!;
    expect(r1.status).toBe('STOLEN');
    expect(r1.swapMode).toBe('UNWANTED');
    expect(r1.sentBackPlayerId).toBe(122);
    expect(r2.status).toBe('BLOCKED');
  });

  it('keeps squads unchanged when both players protect their targeted stars', () => {
    const p1 = makeParticipant('p1', p1Ids, 100);
    const p2 = makeParticipant('p2', p2Ids, 200);
    const subs = new Map<string, TradeSubmission>([
      ['p1', { protectedPlayerIds: [100], targetParticipantId: 'p2', targetPlayerId: 200, unwantedPlayerId: 122 }],
      ['p2', { protectedPlayerIds: [200], targetParticipantId: 'p1', targetPlayerId: 100, unwantedPlayerId: 222 }],
    ]);
    const out = resolveBlindTradeRound([p1, p2], subs, pMap, 1, 9);
    expect(out.results.every((r) => r.status === 'BLOCKED')).toBe(true);
    expect(squadIdsOf(out.participants[0]!)).toContain(100);
    expect(squadIdsOf(out.participants[1]!)).toContain(200);
  });

  it('resolves 3-player conflict without duplicates and preserves 23 players per squad', () => {
    const p1 = makeParticipant('p1', p1Ids, 100);
    const p2 = makeParticipant('p2', p2Ids, 200);
    const p3 = makeParticipant('p3', p3Ids, 300);
    const subs = new Map<string, TradeSubmission>([
      ['p1', { protectedPlayerIds: [100], targetParticipantId: 'p2', targetPlayerId: 200, unwantedPlayerId: 122 }],
      ['p3', { protectedPlayerIds: [300], targetParticipantId: 'p2', targetPlayerId: 200, unwantedPlayerId: 322 }],
      ['p2', { protectedPlayerIds: [205], targetParticipantId: 'p1', targetPlayerId: 100, unwantedPlayerId: 222 }],
    ]);
    const st = createBlindTradeState(1, 1);
    expect(st.subPhase).toBe('SELECTING');
    expect(st.selectionStep).toBe('TARGET');
    expect(st.stepSubmittedParticipantIds).toEqual([]);

    const out = resolveBlindTradeRound([p1, p2, p3], subs, pMap, 1, 55);
    const allIds = out.participants.flatMap(squadIdsOf);
    expect(new Set(allIds).size).toBe(69);
    expect(out.participants.every((p) => squadIdsOf(p).length === 23)).toBe(true);
    // Exactly one of p1/p3 got 200; the other was blocked!
    expect(out.results.filter((r) => r.targetPlayerId === 200 && r.status === 'STOLEN')).toHaveLength(1);
  });

  it('validates synchronized step-by-step TARGET -> PROTECT -> UNWANTED transitions', () => {
    const p1 = makeParticipant('p1', p1Ids, 100);
    const p2 = makeParticipant('p2', p2Ids, 200);

    // Step 1: cannot target self or player not in opponent squad
    expect(validateTradeStep(p1, 'TARGET', 100, 'p1', undefined, [p1, p2]).ok).toBe(false);
    expect(validateTradeStep(p1, 'TARGET', 100, 'p2', undefined, [p1, p2]).ok).toBe(false);
    expect(validateTradeStep(p1, 'TARGET', 200, 'p2', undefined, [p1, p2]).ok).toBe(true);

    // Step 2: must protect own squad member
    expect(validateTradeStep(p1, 'PROTECT', 200, undefined, { targetParticipantId: 'p2', targetPlayerId: 200 }, [p1, p2]).ok).toBe(false);
    expect(validateTradeStep(p1, 'PROTECT', 100, undefined, { targetParticipantId: 'p2', targetPlayerId: 200 }, [p1, p2]).ok).toBe(true);

    // Step 3: cannot pick protected player as unwanted, nor skip previous steps
    const fullDraft = { targetParticipantId: 'p2', targetPlayerId: 200, protectedPlayerId: 100 };
    const blockedUnwanted = validateTradeStep(p1, 'UNWANTED', 100, undefined, fullDraft, [p1, p2]);
    expect(blockedUnwanted.ok).toBe(false);
    if (!blockedUnwanted.ok) expect(blockedUnwanted.code).toBe('PLAYER_LOCKED');

    expect(validateTradeStep(p1, 'UNWANTED', 122, undefined, fullDraft, [p1, p2]).ok).toBe(true);
  });
});
