import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  parseEaFile,
  parseMetadataXml,
  readEaFile,
  type EaFile,
  type EaRecord,
} from 'eafc-db-kit';
import { CATALOG_SCHEMA_VERSION, MIN_DONOR_GK_COUNT, MIN_DONOR_SQUAD_SIZE, positionGroupOf } from '../../shared/constants';
import { isEligibleDraftLeagueAndOvr, isPlayableMensClub } from '../../shared/draftEngine';
import {
  FC27_ASSETS,
  FC27_CONTAINER,
  FC27_LEAGUE_IDS,
  FC27_PLAYER_COLUMNS,
  FC27_SPECIAL_IDS,
  FC27_TABLES,
  FC27_TEAM_COLUMNS,
  FC27_TEAMSHEET_ROLES,
  EUROPEAN_LOWER_LEAGUE_IDS,
  EUROPEAN_TOP_LEAGUE_IDS,
} from '../../shared/fc27Schema';
import { computeFaceStats } from '../../shared/statsFormula';
import type {
  CatalogPayload,
  ClubEntry,
  ExportRequest,
  ExportResult,
  LeagueEntry,
  ManagerEntry,
  OpdErrorCode,
  PlayerCatalogEntry,
} from '../../shared/types';
import { crc32Mpeg2, serializeFc27SquadInPlace } from './fc27BinaryWriter';
import type { RatingsCacheFile } from './storage';

export type WorkerRequest =
  | {
      readonly kind: 'extractCatalog';
      readonly baseFilePath: string;
      readonly schemaOverridePath: string | null;
      readonly bundledSchemaPath: string | null;
      readonly ratingsCache: RatingsCacheFile | null;
    }
  | {
      readonly kind: 'exportSquad';
      readonly request: ExportRequest;
      readonly schemaOverridePath: string | null;
      readonly bundledSchemaPath: string | null;
    };

export type WorkerResponse =
  | { readonly ok: true; readonly kind: 'extractCatalog'; readonly catalog: CatalogPayload }
  | { readonly ok: true; readonly kind: 'exportSquad'; readonly result: ExportResult }
  | { readonly ok: false; readonly code: OpdErrorCode; readonly message: string };

const EURO_TOP_SET = new Set<number>(EUROPEAN_TOP_LEAGUE_IDS);
const EURO_LOWER_SET = new Set<number>(EUROPEAN_LOWER_LEAGUE_IDS);
const FREE_AGENT_IDS = new Set<number>([
  FC27_SPECIAL_IDS.freeAgentsTeamId,
  FC27_SPECIAL_IDS.secondaryFreeAgentsTeamId,
  FC27_SPECIAL_IDS.freeAgentManagersTeamId,
]);

const SUPPORT_ROLE_FIELDS = [
  'throwerleft',
  'throwerright',
  'cksupport1',
  'cksupport2',
  'cksupport3',
  'cksupport4',
  'cksupport5',
  'cksupport6',
  'cksupport7',
  'cksupport8',
  'cksupport9',
] as const;

/** Approximate FC 27 player age from birthdate days since 1582-10-14 */
function computeAgeFromBirthdate(birthdateDays: number): number {
  if (!Number.isFinite(birthdateDays) || birthdateDays <= 0) return 25;
  const epochMs = Date.UTC(1582, 9, 14) + birthdateDays * 86400000;
  const birthYear = new Date(epochMs).getUTCFullYear();
  const age = 2026 - birthYear;
  return age >= 15 && age <= 50 ? age : 25;
}

async function readSquadFile(
  filePath: string,
  schemaOverridePath: string | null,
  bundledSchemaPath: string | null,
): Promise<{ file: EaFile; bytes: Uint8Array; sha256: string }> {
  const bytes = await fs.readFile(filePath);
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  let resolvedXmlPath: string | null = null;
  if (schemaOverridePath) {
    resolvedXmlPath = schemaOverridePath;
  } else if (bundledSchemaPath) {
    try {
      await fs.access(bundledSchemaPath);
      resolvedXmlPath = bundledSchemaPath;
    } catch {
      throw Object.assign(
        new Error(`Bundled FC 27 XML schema descriptor not found at ${bundledSchemaPath}.`),
        { opdCode: 'SCHEMA_ASSETS_MISSING' as OpdErrorCode },
      );
    }
  }

  if (resolvedXmlPath) {
    const xmlText = await fs.readFile(resolvedXmlPath, 'utf8');
    const metadata = parseMetadataXml(xmlText);
    const { withFileOperations } = await import('eafc-db-kit');
    const parsed = withFileOperations(
      parseEaFile(bytes, { metadata, kind: 'squad', fileName: path.basename(filePath) }),
      'FC 27',
    );
    return { file: parsed, bytes, sha256 };
  }

  const file = await readEaFile(filePath, { version: 'FC 27', kind: 'squad' });
  return { file, bytes, sha256 };
}

function getMainDb(file: EaFile) {
  const db =
    file.databases.find(
      (d) =>
        d.tables.some((t) => t.name === FC27_TABLES.players) &&
        d.tables.some((t) => t.name === FC27_TABLES.teams) &&
        d.tables.some((t) => t.name === FC27_TABLES.teamPlayerLinks),
    ) ?? file.databases[0];
  if (!db) throw new Error('Main roster database not found inside FC 27 squad file.');
  return db;
}

export async function handleExtractCatalog(
  baseFilePath: string,
  schemaOverridePath: string | null,
  bundledSchemaPath: string | null,
  ratingsCache: RatingsCacheFile | null,
): Promise<CatalogPayload> {
  const { file, bytes, sha256 } = await readSquadFile(
    baseFilePath,
    schemaOverridePath,
    bundledSchemaPath,
  );
  const db = getMainDb(file);
  const tbl = (name: string) => db.tables.find((t) => t.name === name)?.records ?? [];

  const rawPlayers = tbl(FC27_TABLES.players);
  const rawTeams = tbl(FC27_TABLES.teams);
  const rawLeagues = tbl(FC27_TABLES.leagues);
  const rawLtl = tbl(FC27_TABLES.leagueTeamLinks);
  const rawTpl = tbl(FC27_TABLES.teamPlayerLinks);
  const rawManagers = tbl(FC27_TABLES.managers);
  const rawEditedNames = tbl(FC27_TABLES.editedPlayerNames);
  const rawDcNames = tbl(FC27_TABLES.dcPlayerNames);

  const teamById = new Map<number, EaRecord>(rawTeams.map((t) => [Number(t.teamid), t]));
  const playerById = new Map<number, EaRecord>(rawPlayers.map((p) => [Number(p.playerid), p]));
  const teamLeagueMap = new Map<number, number>(rawLtl.map((r) => [Number(r.teamid), Number(r.leagueid)]));

  const dcNameMap = new Map<number, string>();
  for (const row of rawDcNames) {
    const id = Number(row.nameid);
    const val = String(row.name ?? '').trim();
    if (id > 0 && val) dcNameMap.set(id, val);
  }

  const editedNameMap = new Map<number, { name: string; shortName: string }>();
  for (const row of rawEditedNames) {
    const pid = Number(row.playerid);
    const common = String(row.commonname ?? '').trim();
    const first = String(row.firstname ?? '').trim();
    const last = String(row.surname ?? '').trim();
    const name = common || [first, last].filter(Boolean).join(' ');
    if (name) editedNameMap.set(pid, { name, shortName: common || last || first || name });
  }

  const cachedPlayers = ratingsCache?.players ?? {};
  const cachedCrests = ratingsCache?.crests ?? {};
  const cachedFlags = ratingsCache?.flags ?? {};

  // Build playable men's leagues & clubs
  const clubs: ClubEntry[] = [];
  const playableLeagueIds = new Set<number>();
  for (const team of rawTeams) {
    const teamId = Number(team[FC27_TEAM_COLUMNS.id]);
    const leagueId = teamLeagueMap.get(teamId);
    if (leagueId === undefined) continue;
    const teamName = String(team[FC27_TEAM_COLUMNS.name] ?? '').trim();
    const gender = Number(team[FC27_TEAM_COLUMNS.gender] ?? 0);
    if (!isPlayableMensClub(teamId, leagueId, gender, teamName)) continue;
    playableLeagueIds.add(leagueId);
    clubs.push({
      teamId,
      name: teamName,
      leagueId,
      overall: Number(team[FC27_TEAM_COLUMNS.overall] ?? 70),
      attack: Number(team[FC27_TEAM_COLUMNS.attack] ?? 70),
      midfield: Number(team[FC27_TEAM_COLUMNS.midfield] ?? 70),
      defense: Number(team[FC27_TEAM_COLUMNS.defense] ?? 70),
      color1: {
        r: Number(team.teamcolor1r ?? 30),
        g: Number(team.teamcolor1g ?? 35),
        b: Number(team.teamcolor1b ?? 45),
      },
      color2: {
        r: Number(team.teamcolor2r ?? 220),
        g: Number(team.teamcolor2g ?? 225),
        b: Number(team.teamcolor2b ?? 230),
      },
      color3: {
        r: Number(team.teamcolor3r ?? 184),
        g: Number(team.teamcolor3g ?? 255),
        b: Number(team.teamcolor3b ?? 44),
      },
      crestUrl: cachedCrests[String(teamId)] ?? FC27_ASSETS.clubCrestFallbackUrl(teamId),
    });
  }
  clubs.sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name));

  const leagues: LeagueEntry[] = [];
  for (const lg of rawLeagues) {
    const leagueId = Number(lg.leagueid);
    if (!playableLeagueIds.has(leagueId)) continue;
    leagues.push({
      leagueId,
      name: String(lg.leaguename ?? `League ${leagueId}`),
      countryId: Number(lg.countryid ?? 0),
      isEuropeanTop: EURO_TOP_SET.has(leagueId),
      isEuropeanLower: EURO_LOWER_SET.has(leagueId),
      isMls: leagueId === FC27_LEAGUE_IDS.mls,
      isSaudi: leagueId === FC27_LEAGUE_IDS.saudiProLeague,
    });
  }
  leagues.sort((a, b) => Number(b.isEuropeanTop) - Number(a.isEuropeanTop) || a.name.localeCompare(b.name));

  // Build eligible men's 75+ (Europe) / 80+ (MLS & Saudi) player catalog
  const seenPlayers = new Set<number>();
  const players: PlayerCatalogEntry[] = [];
  for (const link of rawTpl) {
    const playerId = Number(link.playerid);
    if (seenPlayers.has(playerId)) continue;
    const teamId = Number(link.teamid);
    const leagueId = teamLeagueMap.get(teamId);
    const team = teamById.get(teamId);
    const rawP = playerById.get(playerId);
    if (!team || !rawP || leagueId === undefined) continue;
    if (Number(team.gender) !== FC27_SPECIAL_IDS.genderMale) continue;
    if (Number(rawP[FC27_PLAYER_COLUMNS.gender]) !== FC27_SPECIAL_IDS.genderMale) continue;

    const overall = Number(rawP[FC27_PLAYER_COLUMNS.overall] ?? 0);
    if (!isEligibleDraftLeagueAndOvr(leagueId, teamId, overall)) continue;

    const primaryPos = Number(rawP.preferredposition1 ?? 14);
    const altPositions: number[] = [];
    for (const key of FC27_PLAYER_COLUMNS.preferredPositions.slice(1)) {
      const code = Number(rawP[key] ?? -1);
      if (code >= 0 && code <= 27 && code !== primaryPos && !altPositions.includes(code)) {
        altPositions.push(code);
      }
    }

    const edited = editedNameMap.get(playerId);
    const cached = cachedPlayers[String(playerId)];
    const dcCommon = dcNameMap.get(Number(rawP.commonnameid ?? 0)) ?? '';
    const dcFirst = dcNameMap.get(Number(rawP.firstnameid ?? 0)) ?? '';
    const dcLast = dcNameMap.get(Number(rawP.lastnameid ?? 0)) ?? '';
    const dcFull = dcCommon || [dcFirst, dcLast].filter(Boolean).join(' ').trim();
    const dcShort = dcCommon || dcLast || dcFirst;
    const displayName = edited?.name ?? cached?.name ?? (dcFull || `Player #${playerId}`);
    const shortName = edited?.shortName ?? cached?.shortName ?? (dcShort || `#${playerId}`);
    const nationalityId = Number(rawP[FC27_PLAYER_COLUMNS.nationality] ?? 0);

    seenPlayers.add(playerId);
    players.push({
      playerId,
      name: displayName,
      shortName,
      fromTeamId: teamId,
      leagueId,
      nationalityId,
      overall,
      primaryPos,
      altPositions,
      jerseyNumber: Math.max(1, Math.min(99, Number(link.jerseynumber ?? 10) || 10)),
      age: computeAgeFromBirthdate(Number(rawP[FC27_PLAYER_COLUMNS.birthdate] ?? 0)),
      stats: computeFaceStats(rawP as Record<string, unknown>),
      portraitUrl: FC27_ASSETS.playerPortraitUrl(playerId),
      flagUrl: cachedFlags[String(nationalityId)] ?? null,
    });
  }
  players.sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name));

  // Build real men's club manager pool
  const playableClubSet = new Set(clubs.map((c) => c.teamId));
  const managers: ManagerEntry[] = [];
  const seenMgrs = new Set<number>();
  for (const m of rawManagers) {
    const managerId = Number(m.managerid);
    const teamId = Number(m.teamid);
    if (seenMgrs.has(managerId) || !playableClubSet.has(teamId)) continue;
    if (Number(m.gender ?? 0) !== FC27_SPECIAL_IDS.genderMale) continue;
    const common = String(m.commonname ?? '').trim();
    const first = String(m.firstname ?? '').trim();
    const last = String(m.surname ?? '').trim();
    const name = common || [first, last].filter(Boolean).join(' ').trim();
    if (!name) continue;
    seenMgrs.add(managerId);
    managers.push({
      managerId,
      name,
      teamId,
      nationalityId: Number(m.nationality ?? 0),
      starRating: Number(m.starrating ?? 3),
    });
  }
  managers.sort((a, b) => b.starRating - a.starRating || a.name.localeCompare(b.name));

  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    baseFileName: path.basename(baseFilePath),
    baseFilePath,
    baseFileSha256: sha256,
    baseFileByteLength: bytes.byteLength,
    extractedAt: new Date().toISOString(),
    players,
    clubs,
    leagues,
    managers,
  };
}

/**
 * Exports a draft session strictly following the verified Phase 0 TEST_A invariants:
 * - Capacity-preserving in-place binary writer (`serializeFc27SquadInPlace`).
 * - ALL 12 bench/reserve slots (indices 11..22) marked `position = 28` (`SUB`).
 * - `playerloans` (`ZrAO`) row count NEVER shrunk (snapshot preserved verbatim).
 * - Chosen clubs' native `formations` (`mDGw`) and `default_mentalities` (`ONtg`)
 *   geometry/roles/`sourceformationid` preserved; only `playerid0..10` updated.
 * - Donor clubs protected (`>= 18` total, `>= 1 GK`) and dangling roles sanitized.
 */
export async function handleExportSquad(
  request: ExportRequest,
  schemaOverridePath: string | null,
  bundledSchemaPath: string | null,
): Promise<ExportResult> {
  const { file, bytes: sourceBytes, sha256: actualBaseSha } = await readSquadFile(
    request.baseFilePath,
    schemaOverridePath,
    bundledSchemaPath,
  );
  if (actualBaseSha !== request.expectedBaseSha256) {
    throw Object.assign(new Error('Base squad file changed after draft started.'), {
      opdCode: 'BASE_FILE_CHANGED' as OpdErrorCode,
    });
  }

  const db = getMainDb(file);
  const getTable = (name: string) => db.tables.find((t) => t.name === name);
  const playersTable = getTable(FC27_TABLES.players);
  const teamsTable = getTable(FC27_TABLES.teams);
  const ltlTable = getTable(FC27_TABLES.leagueTeamLinks);
  const tplTable = getTable(FC27_TABLES.teamPlayerLinks);
  const tplVhTable = getTable(FC27_TABLES.teamPlayerLinksVh);
  const dtsTable = getTable(FC27_TABLES.defaultTeamSheets);
  const dmTable = getTable(FC27_TABLES.defaultMentalities);
  const formationsTable = getTable(FC27_TABLES.formations);
  const loansTable = getTable(FC27_TABLES.playerLoans);

  if (!playersTable || !teamsTable || !ltlTable || !tplTable || !dtsTable || !dmTable || !formationsTable) {
    throw Object.assign(new Error('Required FC 27 tables missing from squad file.'), {
      opdCode: 'UNSUPPORTED_DB_HEADER' as OpdErrorCode,
    });
  }

  // Snapshot `playerloans` (`ZrAO`) so row count NEVER shrinks (TEST_A invariant!)
  const originalLoanRecords = loansTable ? loansTable.records.map((r) => ({ ...r })) : null;
  const loanByPlayerId = new Map<number, EaRecord>();
  if (originalLoanRecords) {
    for (const row of originalLoanRecords) {
      loanByPlayerId.set(Number(row.playerid), row);
    }
  }

  const teamById = new Map<number, EaRecord>(teamsTable.records.map((t) => [Number(t.teamid), t]));
  const playerById = new Map<number, EaRecord>(playersTable.records.map((p) => [Number(p.playerid), p]));
  const teamLeague = new Map<number, number>(ltlTable.records.map((r) => [Number(r.teamid), Number(r.leagueid)]));
  const tplRecords = tplTable.records as EaRecord[];
  const dtsRecords = dtsTable.records as EaRecord[];
  const dtsByTeam = new Map<number, EaRecord>(dtsRecords.map((r) => [Number(r.teamid), r]));
  const dmRecords = dmTable.records as EaRecord[];
  const formRecords = formationsTable.records as EaRecord[];

  const findPrimaryClubLink = (playerId: number): EaRecord | null => {
    const links = tplRecords.filter((r) => Number(r.playerid) === playerId);
    return (
      links.find((r) => {
        const tid = Number(r.teamid);
        const lid = teamLeague.get(tid);
        const t = teamById.get(tid);
        return (
          t !== undefined &&
          Number(t.gender) === FC27_SPECIAL_IDS.genderMale &&
          lid !== undefined &&
          isPlayableMensClub(tid, lid, Number(t.gender), String(t.teamname ?? ''))
        );
      }) ??
      links.find((r) => Number(r.teamid) === FC27_SPECIAL_IDS.freeAgentsTeamId) ??
      null
    );
  };

  // Capture each drafted player's original club & jersey BEFORE any moves
  const allDraftedIds = new Set<number>();
  const origClubByPlayer = new Map<number, number>();
  const origJerseyByPlayer = new Map<number, number>();
  const donorClubs = new Set<number>();
  const chosenClubs = new Set<number>(request.teams.map((t) => t.clubId));

  for (const teamInput of request.teams) {
    for (const pid of teamInput.squadPlayerIds) {
      allDraftedIds.add(pid);
      const link = findPrimaryClubLink(pid);
      if (link) {
        const fromTid = Number(link.teamid);
        origClubByPlayer.set(pid, fromTid);
        origJerseyByPlayer.set(pid, Number(link.jerseynumber ?? 10));
        if (fromTid !== teamInput.clubId && !FREE_AGENT_IDS.has(fromTid)) {
          donorClubs.add(fromTid);
        }
      }
    }
  }

  // Build playable non-chosen clubs + live squad sizes for loan-safe parking
  const clubSizeMap = new Map<number, number>();
  for (const r of tplRecords) {
    const tid = Number(r.teamid);
    clubSizeMap.set(tid, (clubSizeMap.get(tid) ?? 0) + 1);
  }
  const safeParkingClubs: number[] = [];
  for (const [tid, t] of teamById.entries()) {
    if (chosenClubs.has(tid) || FREE_AGENT_IDS.has(tid)) continue;
    if (!dtsByTeam.has(tid)) continue;
    const lid = teamLeague.get(tid);
    if (lid === undefined) continue;
    if (!isPlayableMensClub(tid, lid, Number(t.gender), String(t.teamname ?? ''))) continue;
    safeParkingClubs.push(tid);
  }

  const findSafeLoanParkingClub = (excludeClubIds: ReadonlySet<number>): number | null => {
    let bestId: number | null = null;
    let bestSize = Number.POSITIVE_INFINITY;
    for (const tid of safeParkingClubs) {
      if (excludeClubIds.has(tid)) continue;
      const sz = clubSizeMap.get(tid) ?? 0;
      if (sz >= 45) continue;
      if (sz < bestSize) {
        bestSize = sz;
        bestId = tid;
      }
    }
    return bestId;
  };

  const resetLinkSeasonStats = (link: EaRecord): void => {
    link.leaguegoals = 0;
    link.leagueappearances = 0;
    link.yellows = 0;
    link.reds = 0;
    link.istopscorer = 0;
    link.isamongtopscorers = 0;
    link.isamongtopscorersinteam = 0;
    link.leaguegoalsprevmatch = 0;
    link.leaguegoalsprevthreematches = 0;
  };

  const compactBenchSlotsRemovingPlayer = (clubId: number, pid: number): void => {
    const sheet = dtsByTeam.get(clubId);
    if (!sheet) return;
    const keptSlots: number[] = [];
    for (let i = 11; i < FC27_CONTAINER.maxTeamSquadSize; i++) {
      const id = Number(sheet[`playerid${i}`]);
      if (id > 0 && id !== pid) keptSlots.push(id);
    }
    for (let i = 11; i < FC27_CONTAINER.maxTeamSquadSize; i++) {
      sheet[`playerid${i}`] = keptSlots[i - 11] ?? FC27_SPECIAL_IDS.emptyPlayerSlot;
    }
  };

  /**
   * Evict a non-drafted player from a chosen club cleanly WITHOUT ever putting
   * a loaned player into Free Agents (111592) or creating a self-loan.
   */
  const evictPlayerFromClub = (pid: number, fromClubId: number): void => {
    const link = tplRecords.find((r) => Number(r.teamid) === fromClubId && Number(r.playerid) === pid);
    if (!link) return;

    const loanRow = loanByPlayerId.get(pid);
    if (loanRow) {
      const parentId = Number(loanRow.teamidloanedfrom);
      const parkingClubId = findSafeLoanParkingClub(new Set([fromClubId, parentId]));
      if (parkingClubId !== null) {
        const usedJerseys = new Set<number>(
          tplRecords
            .filter((r) => Number(r.teamid) === parkingClubId)
            .map((r) => Number(r.jerseynumber)),
        );
        let assignedJersey = Number(link.jerseynumber);
        if (!Number.isInteger(assignedJersey) || assignedJersey < 1 || assignedJersey > 99 || usedJerseys.has(assignedJersey)) {
          assignedJersey = 99;
          for (let n = 35; n <= 99; n++) {
            if (!usedJerseys.has(n)) {
              assignedJersey = n;
              break;
            }
          }
          if (usedJerseys.has(assignedJersey)) {
            for (let n = 1; n <= 99; n++) {
              if (!usedJerseys.has(n)) {
                assignedJersey = n;
                break;
              }
            }
          }
        }

        link.teamid = parkingClubId;
        link.position = FC27_SPECIAL_IDS.reservePositionCode;
        link.jerseynumber = assignedJersey;
        resetLinkSeasonStats(link);

        if (tplVhTable) {
          for (const vr of tplVhTable.records as EaRecord[]) {
            if (Number(vr.teamid) === fromClubId && Number(vr.playerid) === pid) {
              vr.teamid = parkingClubId;
              vr.position = FC27_SPECIAL_IDS.reservePositionCode;
            }
          }
        }

        compactBenchSlotsRemovingPlayer(fromClubId, pid);
        const destSheet = dtsByTeam.get(parkingClubId);
        if (destSheet) {
          for (let i = 11; i < FC27_CONTAINER.maxTeamSquadSize; i++) {
            if (Number(destSheet[`playerid${i}`]) <= 0) {
              destSheet[`playerid${i}`] = pid;
              break;
            }
          }
        }

        clubSizeMap.set(fromClubId, Math.max(0, (clubSizeMap.get(fromClubId) ?? 1) - 1));
        clubSizeMap.set(parkingClubId, (clubSizeMap.get(parkingClubId) ?? 0) + 1);
        return;
      }
    }

    // Non-loaned player (or fallback): move to Free Agents (111592)
    link.teamid = FC27_SPECIAL_IDS.freeAgentsTeamId;
    link.position = FC27_SPECIAL_IDS.reservePositionCode;
    const jn = Number(link.jerseynumber);
    if (!Number.isInteger(jn) || jn < 1) {
      link.jerseynumber = 99;
    }
    resetLinkSeasonStats(link);

    if (tplVhTable) {
      for (const vr of tplVhTable.records as EaRecord[]) {
        if (Number(vr.teamid) === fromClubId && Number(vr.playerid) === pid) {
          vr.teamid = FC27_SPECIAL_IDS.freeAgentsTeamId;
          vr.position = FC27_SPECIAL_IDS.reservePositionCode;
        }
      }
    }

    compactBenchSlotsRemovingPlayer(fromClubId, pid);
    clubSizeMap.set(fromClubId, Math.max(0, (clubSizeMap.get(fromClubId) ?? 1) - 1));
  };

  // Step 1: Make room in destination clubs so `current + 23 <= 52`
  for (const teamInput of request.teams) {
    const currentLinks = tplRecords.filter((r) => Number(r.teamid) === teamInput.clubId);
    if (currentLinks.length <= 28) continue;
    const sheet = dtsByTeam.get(teamInput.clubId);
    const starterSet = new Set<number>(
      sheet ? Array.from({ length: 11 }, (_, i) => Number(sheet[`playerid${i}`])) : [],
    );
    let needToFree = currentLinks.length - 28;
    for (const link of currentLinks) {
      if (needToFree <= 0) break;
      const pid = Number(link.playerid);
      if (allDraftedIds.has(pid) || starterSet.has(pid)) continue;
      evictPlayerFromClub(pid, teamInput.clubId);
      needToFree--;
    }
  }

  // Step 2: Transfer drafted players into their chosen clubs via eafc-db-kit
  for (const teamInput of request.teams) {
    for (const pid of teamInput.squadPlayerIds) {
      const link = findPrimaryClubLink(pid);
      const fromTid = link ? Number(link.teamid) : origClubByPlayer.get(pid);
      if (fromTid === undefined || fromTid === teamInput.clubId) continue;
      file.transferPlayer(pid, teamInput.clubId, { fromTeamId: fromTid });
      clubSizeMap.set(fromTid, Math.max(0, (clubSizeMap.get(fromTid) ?? 1) - 1));
      clubSizeMap.set(teamInput.clubId, (clubSizeMap.get(teamInput.clubId) ?? 0) + 1);
    }
  }

  // Restore `playerloans` (`ZrAO`) verbatim if any transfer removed a loan entry,
  // and guard against self-loans (when a loaned player is drafted into their own parent club).
  if (loansTable && originalLoanRecords) {
    (loansTable as { records: readonly EaRecord[] }).records = originalLoanRecords;
    for (const teamInput of request.teams) {
      for (const pid of teamInput.squadPlayerIds) {
        const loanRow = loanByPlayerId.get(pid);
        if (loanRow && Number(loanRow.teamidloanedfrom) === teamInput.clubId) {
          const altParent = findSafeLoanParkingClub(new Set([teamInput.clubId]));
          if (altParent !== null) {
            loanRow.teamidloanedfrom = altParent;
          }
        }
      }
    }
  }

  // Step 3: Assign unique jerseys, native XI positions + ALL 12 bench/res as SUB(28),
  // update default_teamsheets, ONLY playerid0..10 in default_mentalities, and teams roles.
  for (const teamInput of request.teams) {
    const clubTeam = teamById.get(teamInput.clubId);
    const sheet = dtsRecords.find((r) => Number(r.teamid) === teamInput.clubId);
    const mentality = dmRecords.find((m) => Number(m.teamid) === teamInput.clubId);
    const nativeForm = formRecords.find((f) => Number(f.teamid) === teamInput.clubId);
    const destSet = new Set<number>(teamInput.squadPlayerIds);
    if (!clubTeam || !sheet) {
      throw new Error(`Club ${teamInput.clubId} missing teams/default_teamsheets row.`);
    }

    const nativePositions = Array.from({ length: 11 }, (_, i) =>
      nativeForm ? Number(nativeForm[`position${i}`]) : mentality ? Number(mentality[`position${i}`]) : i === 0 ? 0 : 14,
    );

    // Order starting XI with a valid GK at slot 0 if user placed GK elsewhere
    const squadIds = [...teamInput.squadPlayerIds];
    const usedJerseys = new Set<number>();
    const pickJersey = (pid: number): number => {
      const rawP = playerById.get(pid);
      const isGk = Number(rawP?.preferredposition1 ?? -1) === 0;
      const orig = origJerseyByPlayer.get(pid) ?? 10;
      if (isGk) {
        for (const n of [1, 13, 23, 25, 30]) {
          if (!usedJerseys.has(n)) {
            usedJerseys.add(n);
            return n;
          }
        }
      }
      if (orig >= 1 && orig <= 99 && !usedJerseys.has(orig)) {
        usedJerseys.add(orig);
        return orig;
      }
      for (let n = 2; n <= 99; n++) {
        if (!usedJerseys.has(n)) {
          usedJerseys.add(n);
          return n;
        }
      }
      throw new Error('Ran out of unique jersey numbers.');
    };

    squadIds.forEach((pid, idx) => {
      const link = tplRecords.find((r) => Number(r.teamid) === teamInput.clubId && Number(r.playerid) === pid);
      if (!link) throw new Error(`Drafted player ${pid} missing link at club ${teamInput.clubId}.`);
      link.jerseynumber = pickJersey(pid);
      // TEST_A INVARIANT: 11 starters use native formation pos, ALL 12 bench/res marked SUB (28)!
      link.position = idx < 11 ? (nativePositions[idx] ?? 14) : 28;
    });

    const captainId = squadIds.includes(teamInput.captainPlayerId)
      ? teamInput.captainPlayerId
      : (squadIds[10] ?? squadIds[0]!);
    const outfieldStarters = squadIds
      .slice(0, 11)
      .filter((pid) => Number(playerById.get(pid)?.preferredposition1 ?? 14) !== 0)
      .sort(
        (a, b) =>
          Number(playerById.get(b)?.overallrating ?? 0) -
          Number(playerById.get(a)?.overallrating ?? 0),
      );
    const kicker = outfieldStarters[0] ?? captainId;
    const kicker2 = outfieldStarters[1] ?? kicker;

    for (let i = 0; i < FC27_CONTAINER.maxTeamSquadSize; i++) {
      sheet[`playerid${i}`] = i < squadIds.length ? (squadIds[i] ?? -1) : FC27_SPECIAL_IDS.emptyPlayerSlot;
    }
    sheet.captainid = captainId;
    sheet.penaltytakerid = captainId;
    sheet.freekicktakerid = kicker;
    sheet.leftfreekicktakerid = kicker;
    sheet.rightfreekicktakerid = kicker2;
    sheet.longkicktakerid = kicker;
    sheet.leftcornerkicktakerid = kicker;
    sheet.rightcornerkicktakerid = kicker2;
    sheet.customsub0in = -1;
    sheet.customsub0out = -1;
    sheet.customsub1in = -1;
    sheet.customsub1out = -1;
    sheet.customsub2in = -1;
    sheet.customsub2out = -1;

    // TEST_A INVARIANT: ONLY update playerid0..10 in default_mentalities (keep native geometry/roles!)
    if (mentality) {
      for (let i = 0; i < 11; i++) {
        mentality[`playerid${i}`] = squadIds[i] ?? -1;
      }
    }

    clubTeam.captainid = captainId;
    clubTeam.penaltytakerid = captainId;
    clubTeam.freekicktakerid = kicker;
    clubTeam.leftfreekicktakerid = kicker;
    clubTeam.rightfreekicktakerid = kicker2;
    clubTeam.longkicktakerid = kicker;
    clubTeam.leftcornerkicktakerid = kicker;
    clubTeam.rightcornerkicktakerid = kicker2;
    clubTeam.throwerleft = 0;
    clubTeam.throwerright = 0;
    for (let i = 1; i <= 9; i++) {
      clubTeam[`cksupport${i}`] = 0;
    }

    // Evict remaining non-drafted original players of this club (loan-safe!)
    const remainingOriginal = tplRecords
      .filter((r) => Number(r.teamid) === teamInput.clubId && !destSet.has(Number(r.playerid)))
      .map((r) => Number(r.playerid));
    for (const pid of remainingOriginal) {
      evictPlayerFromClub(pid, teamInput.clubId);
    }
  }

  // Step 4: Donor club crash protection (< 18 total or < 1 GK)
  let donorTopUps = 0;
  for (const donorId of donorClubs) {
    if (chosenClubs.has(donorId) || FREE_AGENT_IDS.has(donorId)) continue;
    const getClubLinks = () => tplRecords.filter((r) => Number(r.teamid) === donorId);
    const countGks = (links: EaRecord[]) =>
      links.filter((r) => positionGroupOf(Number(playerById.get(Number(r.playerid))?.preferredposition1 ?? -1)) === 'GK')
        .length;

    const getFaCandidates = (onlyGk: boolean) =>
      tplRecords
        .filter((r) => Number(r.teamid) === FC27_SPECIAL_IDS.freeAgentsTeamId)
        .map((r) => ({ pid: Number(r.playerid), p: playerById.get(Number(r.playerid)) }))
        .filter(
          (x) =>
            x.p !== undefined &&
            Number(x.p.gender) === FC27_SPECIAL_IDS.genderMale &&
            !allDraftedIds.has(x.pid) &&
            !loanByPlayerId.has(x.pid),
        )
        .filter((x) => !onlyGk || Number(x.p?.preferredposition1) === 0)
        .sort((a, b) => Number(a.p?.overallrating ?? 0) - Number(b.p?.overallrating ?? 0));

    while (countGks(getClubLinks()) < MIN_DONOR_GK_COUNT) {
      const gk = getFaCandidates(true)[0];
      if (!gk) break;
      file.transferPlayer(gk.pid, donorId, { fromTeamId: FC27_SPECIAL_IDS.freeAgentsTeamId });
      donorTopUps++;
    }
    while (getClubLinks().length < MIN_DONOR_SQUAD_SIZE) {
      const filler = getFaCandidates(false)[0];
      if (!filler) break;
      file.transferPlayer(filler.pid, donorId, { fromTeamId: FC27_SPECIAL_IDS.freeAgentsTeamId });
      donorTopUps++;
    }
  }

  // Re-ensure `playerloans` (`ZrAO`) stays verbatim after donor top-ups
  if (loansTable && originalLoanRecords) {
    (loansTable as { records: readonly EaRecord[] }).records = originalLoanRecords;
  }

  // Step 4b: Sanitize any dangling role references on donor clubs
  let sanitizedRoles = 0;
  for (const donorId of donorClubs) {
    if (chosenClubs.has(donorId) || FREE_AGENT_IDS.has(donorId)) continue;
    const team = teamById.get(donorId);
    const sheet = dtsRecords.find((r) => Number(r.teamid) === donorId);
    const memberIds = new Set<number>(
      tplRecords.filter((r) => Number(r.teamid) === donorId).map((r) => Number(r.playerid)),
    );
    if (memberIds.size === 0) continue;

    const starters = sheet
      ? Array.from({ length: 11 }, (_, i) => Number(sheet[`playerid${i}`])).filter(
          (id) => id > 0 && memberIds.has(id),
        )
      : [];
    const fallback =
      (starters.length > 0 ? starters : [...memberIds])
        .map((pid) => ({ pid, p: playerById.get(pid) }))
        .sort((a, b) => {
          const aGk = Number(a.p?.preferredposition1) === 0 ? 1 : 0;
          const bGk = Number(b.p?.preferredposition1) === 0 ? 1 : 0;
          if (aGk !== bGk) return aGk - bGk;
          return Number(b.p?.overallrating ?? 0) - Number(a.p?.overallrating ?? 0);
        })[0]?.pid ?? [...memberIds][0]!;

    if (team) {
      for (const field of FC27_TEAMSHEET_ROLES) {
        const val = Number(team[field]);
        if (val > 0 && !memberIds.has(val)) {
          team[field] = fallback;
          sanitizedRoles++;
        }
      }
      for (const field of SUPPORT_ROLE_FIELDS) {
        const val = Number(team[field]);
        if (val > 0 && !memberIds.has(val)) {
          team[field] = 0;
          sanitizedRoles++;
        }
      }
    }
    if (sheet) {
      for (const field of FC27_TEAMSHEET_ROLES) {
        const val = Number(sheet[field]);
        if (val > 0 && !memberIds.has(val)) {
          sheet[field] = fallback;
          sanitizedRoles++;
        }
      }
    }
  }

  // Normalize version.isonline = 0 when exporting from a SquadOnline base save
  const versionTable = db.tables.find((t) => t.name === FC27_TABLES.version);
  if (versionTable) {
    for (const row of versionTable.records) {
      if (Number(row.isonline ?? 0) !== 0) {
        row.isonline = 0;
      }
    }
  }

  // Serialize strictly in-place (preserving full capacity, 0x100 trailers, ZrAO & mDGw untouched!)
  const serialized = serializeFc27SquadInPlace(sourceBytes, {
    ...file,
    inGameName: request.displayName,
  });

  // Verify DB header & directory CRCs before writing to disk
  const dbOffset = db.offset;
  const view = new DataView(serialized.buffer, serialized.byteOffset, serialized.byteLength);
  const tc = view.getUint32(dbOffset + 16, true);
  const dirEnd = dbOffset + 24 + tc * 8;
  if (
    view.getUint32(dbOffset + 20, true) !== crc32Mpeg2(serialized.subarray(dbOffset, dbOffset + 20)) ||
    view.getUint32(dirEnd, true) !== crc32Mpeg2(serialized.subarray(dbOffset + 24, dirEnd))
  ) {
    throw new Error('Serialized DB CRC audit failed before write.');
  }

  // Atomic write to .tmp -> verify size > 0 -> rename to final target
  await fs.mkdir(request.outputDir, { recursive: true });
  const tmpPath = path.join(request.outputDir, `${request.fileName}.tmp`);
  const finalPath = path.join(request.outputDir, request.fileName);

  try {
    await fs.rm(tmpPath, { force: true });
    await fs.writeFile(tmpPath, serialized);
    const st = await fs.stat(tmpPath);
    if (st.size !== serialized.byteLength || st.size === 0) {
      throw new Error('Written temporary squad file size mismatch.');
    }
    await fs.rename(tmpPath, finalPath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }

  const sha256 = createHash('sha256').update(serialized).digest('hex');
  return {
    fileName: request.fileName,
    filePath: finalPath,
    displayName: request.displayName,
    byteLength: serialized.byteLength,
    sha256,
    donorTopUps,
    sanitizedRoles,
  };
}

function classifyError(err: unknown): { code: OpdErrorCode; message: string } {
  const custom = (err as { opdCode?: OpdErrorCode } | undefined)?.opdCode;
  if (custom) {
    return { code: custom, message: (err as Error).message };
  }
  const sysCode = (err as NodeJS.ErrnoException | undefined)?.code;
  if (sysCode === 'EBUSY' || sysCode === 'EPERM' || sysCode === 'EACCES') {
    return { code: 'FILE_LOCKED', message: 'Squad file is locked by another process (close or unload it in FC 27).' };
  }
  if (sysCode === 'ENOSPC') {
    return { code: 'DISK_FULL', message: 'Not enough free disk space to write squad file.' };
  }
  const msg = (err as Error | undefined)?.message ?? String(err);
  if (/UNSUPPORTED_DB_HEADER|FBCHUNKS|DB signature|metadata/i.test(msg)) {
    return { code: 'UNSUPPORTED_DB_HEADER', message: msg };
  }
  return { code: 'UNKNOWN', message: msg };
}

// Electron utilityProcess entrypoint (also safe if imported in tests without parentPort)
const parentPort = (process as unknown as {
  parentPort?: {
    on: (event: 'message', listener: (ev: { data: WorkerRequest }) => void) => void;
    postMessage: (msg: WorkerResponse) => void;
  };
}).parentPort;

if (parentPort) {
  parentPort.on('message', async (event) => {
    const req = event.data;
    try {
      if (req.kind === 'extractCatalog') {
        const catalog = await handleExtractCatalog(
          req.baseFilePath,
          req.schemaOverridePath,
          req.bundledSchemaPath,
          req.ratingsCache,
        );
        parentPort.postMessage({ ok: true, kind: 'extractCatalog', catalog });
      } else {
        const result = await handleExportSquad(
          req.request,
          req.schemaOverridePath,
          req.bundledSchemaPath,
        );
        parentPort.postMessage({ ok: true, kind: 'exportSquad', result });
      }
    } catch (err) {
      const classified = classifyError(err);
      parentPort.postMessage({ ok: false, code: classified.code, message: classified.message });
    } finally {
      // Immediately exit so +150-250 MB V8 heap returns to OS right away (Zero Idle RAM!)
      setTimeout(() => process.exit(0), 25);
    }
  });
}
