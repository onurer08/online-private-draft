import { describe, expect, it } from 'vitest';
import {
  computeHeadToHead,
  editMatchScore,
  generateBracket,
  isTournamentFinished,
  submitMatchScore,
} from '../src/shared/bracketEngine';
import type { HistoryEntry } from '../src/shared/types';

describe('bracketEngine', () => {
  it('generates valid brackets with exact BYE counts for N = 2..8', () => {
    for (let n = 2; n <= 8; n++) {
      const ids = Array.from({ length: n }, (_, i) => `p${i + 1}`);
      const st = generateBracket(ids, 'TOURNAMENT', true, 123);
      if (n < 4) {
        expect(st.enableThirdPlace).toBe(false);
        expect(st.matches.some((m) => m.round === 'THIRD_PLACE')).toBe(false);
      } else {
        expect(st.enableThirdPlace).toBe(true);
        expect(st.matches.some((m) => m.round === 'THIRD_PLACE')).toBe(true);
      }
      const byes = st.matches.filter((m) => m.status === 'BYE');
      if (n === 3) expect(byes.length).toBe(1);
      else if (n >= 5 && n <= 8) expect(byes.length).toBe(8 - n);
      else expect(byes.length).toBe(0);
    }
  });

  it('strictly locks FINAL until THIRD_PLACE completes and enforces penalties on knockout draws', () => {
    let st = generateBracket(['a', 'b', 'c', 'd'], 'TOURNAMENT', true, 1);
    const sf1 = st.matches.find((m) => m.id === 'SF1')!;
    const sf2 = st.matches.find((m) => m.id === 'SF2')!;

    // Knockout draw without penalties MUST fail
    const badDraw = submitMatchScore(st, sf1.id, 2, 2);
    expect(badDraw.ok).toBe(false);

    // Knockout draw with unequal penalties succeeds
    const r1 = submitMatchScore(st, sf1.id, 2, 2, 5, 4);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    st = r1.state;

    // Can edit SF1 score while downstream SF/Final is NOT done
    const ed = editMatchScore(st, sf1.id, 3, 1);
    expect(ed.ok).toBe(true);
    if (!ed.ok) return;
    st = ed.state;

    const r2 = submitMatchScore(st, sf2.id, 1, 0);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    st = r2.state;

    // FINAL MUST be locked until THIRD_PLACE is completed!
    const finalBefore = st.matches.find((m) => m.id === 'FINAL')!;
    expect(finalBefore.status).toBe('LOCKED_FOR_THIRD_PLACE');
    const blockedFinal = submitMatchScore(st, 'FINAL', 1, 0);
    expect(blockedFinal.ok).toBe(false);

    // Complete THIRD_PLACE -> unlocks FINAL!
    const r3 = submitMatchScore(st, 'THIRD_PLACE', 2, 1);
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    st = r3.state;
    expect(st.matches.find((m) => m.id === 'FINAL')?.status).toBe('READY');

    // Editing SF1 is now locked because THIRD_PLACE is DONE
    const blockedEdit = editMatchScore(st, 'SF1', 0, 1);
    expect(blockedEdit.ok).toBe(false);

    // Finish FINAL
    const r4 = submitMatchScore(st, 'FINAL', 4, 2);
    expect(r4.ok).toBe(true);
    if (!r4.ok) return;
    st = r4.state;
    expect(isTournamentFinished(st)).toBe(true);
    expect(st.championId).toBeTruthy();
    expect(st.thirdPlaceId).toBeTruthy();
  });

  it('allows draws in FRIENDLY_1V1 and excludes BYEs from H2H W/D/L', () => {
    const f = generateBracket(['a', 'b'], 'FRIENDLY_1V1', false, 5);
    const drawn = submitMatchScore(f, 'FRIENDLY_1', 1, 1);
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;
    expect(drawn.state.championId).toBeNull();

    const byeTour = generateBracket(['a', 'b', 'c'], 'TOURNAMENT', false, 1);
    const history: HistoryEntry[] = [
      {
        id: 'h1',
        createdAt: new Date().toISOString(),
        playMode: 'ONLINE',
        gameMode: 'TOURNAMENT',
        roomCode: 'OPD-TEST',
        squadFileName: 'Squads_OPD_01',
        participants: [
          { id: 'a', name: 'Alice', clubId: 1, clubName: 'Arsenal', formationName: '4-3-3', managerName: null, avgOverall: 85, playerIds: [] },
          { id: 'b', name: 'Bob', clubId: 2, clubName: 'Chelsea', formationName: '4-4-2', managerName: null, avgOverall: 84, playerIds: [] },
          { id: 'c', name: 'Carol', clubId: 3, clubName: 'Liverpool', formationName: '4-2-3-1', managerName: null, avgOverall: 86, playerIds: [] },
        ],
        tournament: byeTour,
      },
    ];
    expect(computeHeadToHead(history, 'Alice')).toEqual([]);
  });
});
