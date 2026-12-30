import { describe, expect, it } from 'vitest';
import {
  DraftPoolManager,
  applyFormationToRoster,
  createEmptyRoster,
  filterEligiblePlayers,
  filterPlayableClubs,
} from '../src/shared/draftEngine';
import { FC27_LEAGUE_IDS, FC27_SPECIAL_IDS } from '../src/shared/fc27Schema';
import type { ClubEntry, ManagerEntry, PlayerCatalogEntry } from '../src/shared/types';

function makePlayer(overrides: Partial<PlayerCatalogEntry> & { playerId: number; gender?: number }): PlayerCatalogEntry & { gender?: number } {
  return {
    name: `Player ${overrides.playerId}`,
    shortName: `P${overrides.playerId}`,
    fromTeamId: 1,
    leagueId: FC27_LEAGUE_IDS.englandPremierLeague,
    nationalityId: 14,
    overall: 80,
    primaryPos: 14,
    altPositions: [],
    jerseyNumber: 10,
    age: 25,
    stats: { pac: 80, sho: 75, pas: 78, dri: 80, def: 60, phy: 72, isGk: false },
    portraitUrl: '',
    flagUrl: null,
    gender: FC27_SPECIAL_IDS.genderMale,
    ...overrides,
  };
}

describe('draftEngine pool filters', () => {
  it('filters strictly male, European 75+, and MLS/Saudi 80+ (rejects 79)', () => {
    const raw = [
      makePlayer({ playerId: 1, overall: 75, leagueId: FC27_LEAGUE_IDS.turkeySuperLig }),
      makePlayer({ playerId: 2, overall: 74, leagueId: FC27_LEAGUE_IDS.englandPremierLeague }),
      makePlayer({ playerId: 3, overall: 90, leagueId: FC27_LEAGUE_IDS.englandPremierLeague, gender: 1 }),
      makePlayer({ playerId: 4, overall: 79, leagueId: FC27_LEAGUE_IDS.mls }),
      makePlayer({ playerId: 5, overall: 80, leagueId: FC27_LEAGUE_IDS.mls }),
      makePlayer({ playerId: 6, overall: 79, leagueId: FC27_LEAGUE_IDS.saudiProLeague }),
      makePlayer({ playerId: 7, overall: 80, leagueId: FC27_LEAGUE_IDS.saudiProLeague }),
      makePlayer({ playerId: 8, overall: 94, leagueId: FC27_LEAGUE_IDS.classicXiLeague }),
      makePlayer({ playerId: 9, overall: 85, leagueId: FC27_LEAGUE_IDS.menNationalTeams }),
    ];
    const ids = filterEligiblePlayers(raw).map((p) => p.playerId).sort((a, b) => a - b);
    expect(ids).toEqual([1, 5, 7]);
  });

  it('excludes national teams, Free Agents, Classic, All-Star, women, and placeholders from Team Select', () => {
    const rgb = { r: 0, g: 0, b: 0 };
    const clubs: (ClubEntry & { gender?: number })[] = [
      { teamId: 325, name: 'Galatasaray', leagueId: FC27_LEAGUE_IDS.turkeySuperLig, overall: 80, attack: 80, midfield: 80, defense: 80, color1: rgb, color2: rgb, color3: rgb, crestUrl: null, gender: 0 },
      { teamId: 111592, name: 'Serbest', leagueId: FC27_LEAGUE_IDS.freeAgentsLeague, overall: 70, attack: 70, midfield: 70, defense: 70, color1: rgb, color2: rgb, color3: rgb, crestUrl: null, gender: 0 },
      { teamId: 1335, name: 'Fransa', leagueId: FC27_LEAGUE_IDS.menNationalTeams, overall: 85, attack: 85, midfield: 85, defense: 85, color1: rgb, color2: rgb, color3: rgb, crestUrl: null, gender: 0 },
      { teamId: 111205, name: 'Classic XI', leagueId: FC27_LEAGUE_IDS.classicXiLeague, overall: 92, attack: 92, midfield: 92, defense: 92, color1: rgb, color2: rgb, color3: rgb, crestUrl: null, gender: 0 },
      { teamId: 111596, name: 'MLS All Stars', leagueId: FC27_LEAGUE_IDS.restOfWorldMen, overall: 82, attack: 82, midfield: 82, defense: 82, color1: rgb, color2: rgb, color3: rgb, crestUrl: null, gender: 0 },
      { teamId: 116325, name: 'FC Barcelona', leagueId: FC27_LEAGUE_IDS.womenLigaF, overall: 88, attack: 88, midfield: 88, defense: 88, color1: rgb, color2: rgb, color3: rgb, crestUrl: null, gender: 1 },
      { teamId: 132727, name: '*TeamName_Abbr15_132727', leagueId: FC27_LEAGUE_IDS.restOfWorldMen, overall: 70, attack: 70, midfield: 70, defense: 70, color1: rgb, color2: rgb, color3: rgb, crestUrl: null, gender: 0 },
    ];
    const filtered = filterPlayableClubs(clubs);
    expect(filtered.map((c) => c.teamId)).toEqual([325]);
  });
});

describe('DraftPoolManager reservation & fairness', () => {
  it('prevents duplicate playerIds across 8 concurrent players and caps 90+ elites per offer', () => {
    const players: PlayerCatalogEntry[] = [];
    // 11 elites (90+) matching FC 27 real pool
    for (let i = 1; i <= 11; i++) {
      players.push(makePlayer({ playerId: i, overall: 90 + (i % 2), primaryPos: i % 2 === 0 ? 25 : 14 }));
    }
    // 40 captains (88-89)
    for (let i = 12; i <= 51; i++) {
      players.push(makePlayer({ playerId: i, overall: 88 + (i % 2), primaryPos: i % 4 === 0 ? 5 : 14 }));
    }
    // 120 regular players
    for (let i = 52; i <= 171; i++) {
      players.push(makePlayer({ playerId: i, overall: 75 + (i % 12), primaryPos: i % 20 === 0 ? 0 : i % 3 === 0 ? 5 : i % 3 === 1 ? 14 : 25 }));
    }
    const managers: ManagerEntry[] = Array.from({ length: 15 }, (_, i) => ({
      managerId: 1000 + i,
      name: `Manager ${i}`,
      teamId: i + 1,
      nationalityId: 14,
      starRating: 4,
    }));

    const pool = new DraftPoolManager(players, managers, 42);
    const seenAcrossOffers = new Set<number>();

    // All 8 players open captain offers simultaneously with GUARANTEED_90_PLUS
    const offers = [];
    for (let p = 0; p < 8; p++) {
      const offer = pool.createCaptainOffer(`p${p}`, 'GUARANTEED_90_PLUS', 8);
      expect(offer.candidateIds).toHaveLength(5);
      // Every single one of the 8 players gets at least one 90+ card!
      const elitesInOffer = offer.candidateIds.filter((id) => id <= 11);
      expect(elitesInOffer.length).toBe(1);
      for (const id of offer.candidateIds) {
        expect(seenAcrossOffers.has(id)).toBe(false);
        seenAcrossOffers.add(id);
      }
      offers.push({ pid: `p${p}`, offer });
    }

    // Commit p0's pick and confirm the other 4 cards return to the pool (no longer reserved)
    const picked = offers[0]!.offer.candidateIds[0]!;
    const returned = offers[0]!.offer.candidateIds.slice(1);
    expect(pool.commitPlayerPick('p0', picked)).toBe(true);
    const reserved = pool.getReservedSnapshot();
    expect(reserved['p0']).toBeUndefined();
    for (const rId of returned) {
      expect(pool.getPermanentPickedIds()).not.toContain(rId);
    }

    // Release AFK offer frees all 5 cards
    pool.releaseOffer('p1');
    expect(pool.getReservedSnapshot()['p1']).toBeUndefined();

    // Relaxes cleanly from 80+ to 75+ when <5 candidates match 80+
    const thinPool = new DraftPoolManager(
      [
        makePlayer({ playerId: 1, overall: 82, primaryPos: 0 }),
        makePlayer({ playerId: 2, overall: 77, primaryPos: 0 }),
        makePlayer({ playerId: 3, overall: 76, primaryPos: 0 }),
        makePlayer({ playerId: 4, overall: 75, primaryPos: 0 }),
        makePlayer({ playerId: 5, overall: 75, primaryPos: 0 }),
      ],
      managers,
      7,
    );
    const roster = applyFormationToRoster(createEmptyRoster(), 8);
    const gkOffer = thinPool.createSlotOffer('u1', roster.slots[0]!, 'GOLD_80_PLUS');
    expect(gkOffer.candidateIds).toHaveLength(5);
    expect(gkOffer.relaxedFrom).toBe('80+');
  });

  it('draws 86+ rarest (9%), 75-79 low (12%), and 80-85 dominant (79%) on skewed realistic pools', () => {
    const skewedPlayers: PlayerCatalogEntry[] = [];
    let pid = 1;
    // 1000 low (75-79), 250 normal (80-85), 80 high (86+)
    for (let i = 0; i < 1000; i++) skewedPlayers.push(makePlayer({ playerId: pid++, overall: 75 + (i % 5) }));
    for (let i = 0; i < 250; i++) skewedPlayers.push(makePlayer({ playerId: pid++, overall: 80 + (i % 6) }));
    for (let i = 0; i < 80; i++) skewedPlayers.push(makePlayer({ playerId: pid++, overall: 86 + (i % 6) }));
    const pMap = new Map(skewedPlayers.map((p) => [p.playerId, p]));
    const roster = applyFormationToRoster(createEmptyRoster(), 8);

    let lowCount = 0;
    let normalCount = 0;
    let highCount = 0;
    for (let trial = 0; trial < 200; trial++) {
      const pool = new DraftPoolManager(skewedPlayers, [], 1000 + trial);
      const offer = pool.createSlotOffer('u1', roster.slots[6]!, 'NONE');
      for (const id of offer.candidateIds) {
        const ovr = pMap.get(id)!.overall;
        if (ovr <= 79) lowCount++;
        else if (ovr <= 85) normalCount++;
        else highCount++;
      }
    }
    expect(highCount).toBeLessThan(lowCount);
    expect(lowCount).toBeLessThan(normalCount);
    expect(normalCount).toBeGreaterThan(650);
    expect(highCount).toBeGreaterThan(45);
    expect(highCount).toBeLessThan(150);
  });

  it('deals superstar 90+ captains mixed with occasional 1-2 wildcard (75-87) cards', () => {
    const players: PlayerCatalogEntry[] = [];
    let pid = 1;
    for (let i = 0; i < 12; i++) players.push(makePlayer({ playerId: pid++, overall: i < 2 ? 91 : 90 }));
    for (let i = 0; i < 5; i++) players.push(makePlayer({ playerId: pid++, overall: 89 }));
    for (let i = 0; i < 12; i++) players.push(makePlayer({ playerId: pid++, overall: 88 }));
    for (let i = 0; i < 80; i++) players.push(makePlayer({ playerId: pid++, overall: 75 + (i % 13) }));
    const pMap = new Map(players.map((p) => [p.playerId, p]));

    let offersWith90 = 0;
    let allStarOffers = 0;
    let wildcardOffers = 0;
    for (let t = 0; t < 40; t++) {
      const pool = new DraftPoolManager(players, [], 2000 + t);
      const offer = pool.createCaptainOffer('u1', 'NONE', 2);
      const ovrs = offer.candidateIds.map((id) => pMap.get(id)!.overall);
      expect(ovrs).toHaveLength(5);
      expect(ovrs.filter((o) => o >= 88).length).toBeGreaterThanOrEqual(3);
      if (ovrs.some((o) => o >= 90)) offersWith90++;
      if (ovrs.every((o) => o >= 88)) allStarOffers++;
      else wildcardOffers++;
    }
    expect(offersWith90).toBe(40);
    expect(allStarOffers).toBeGreaterThan(0);
    expect(wildcardOffers).toBeGreaterThan(0);
  });
});
