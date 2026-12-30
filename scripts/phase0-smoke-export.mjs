import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readEaFile } from 'eafc-db-kit';
import { crc32Mpeg2, serializeFc27SquadInPlace } from '../src/main/services/fc27BinaryWriter.ts';

const settingsDir = path.join(process.env.LOCALAPPDATA ?? '', 'EA SPORTS FC 27', 'settings');
const dirEntries = await fs.readdir(settingsDir);
const baseCandidates = [];
for (const name of dirEntries) {
  if (!name.startsWith('Squads') || name.startsWith('Squads_OPD_')) continue;
  const full = path.join(settingsDir, name);
  const st = await fs.stat(full);
  if (st.isFile()) baseCandidates.push({ name, full, mtimeMs: st.mtimeMs });
}
baseCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
const selectedBase = baseCandidates[0];
if (!selectedBase) {
  throw new Error(`No base Squads* file found in ${settingsDir}`);
}
const sourcePath = selectedBase.full;
console.log('Selected base squad file:', selectedBase.name);
const outFileName = 'Squads_OPD_02';
const outTmpPath = path.join(settingsDir, `${outFileName}.tmp`);
const outPath = path.join(settingsDir, outFileName);

const FREE_AGENTS_TEAM_ID = 111592;
const EXCLUDED_LEAGUES = new Set([78, 111, 382, 383, 2000, 2028, 2092, 2136, 2215, 2216, 2218, 2221, 2222, 2226, 2240, 2255, 2260, 2261, 2262, 2263]);
const EURO_AND_STAR_LEAGUES = new Set([
  1, 4, 10, 13, 14, 16, 17, 19, 20, 31, 32, 39, 41, 50, 53, 54, 56, 60, 61, 65, 66, 68, 80, 189, 308, 330, 350, 2076,
]);

const sha256Of = async (filePath) => {
  const b = await fs.readFile(filePath);
  return { byteLength: b.byteLength, sha256: createHash('sha256').update(b).digest('hex') };
};

const beforeSource = await sha256Of(sourcePath);
console.log('Source BEFORE:', beforeSource);

// Unfiltered read (required for transferPlayer)
const file = await readEaFile(sourcePath, { version: 'FC 27', kind: 'squad' });
const db = file.databases[0];
const getTable = (name) => db.tables.find((t) => t.name === name);

const playersTable = getTable('players');
const teamsTable = getTable('teams');
const ltlTable = getTable('leagueteamlinks');
const tplTable = getTable('teamplayerlinks');
const dtsTable = getTable('default_teamsheets');
const dmTable = getTable('default_mentalities');
const formationsTable = getTable('formations');
const loansTable = getTable('playerloans');
const managersTable = getTable('manager');

const teamById = new Map(teamsTable.records.map((t) => [Number(t.teamid), t]));
const playerById = new Map(playersTable.records.map((p) => [Number(p.playerid), p]));
const teamLeague = new Map(ltlTable.records.map((r) => [Number(r.teamid), Number(r.leagueid)]));

// Find playable club link for any player
const findPrimaryClubLink = (playerId) => {
  const links = tplTable.records.filter((r) => Number(r.playerid) === playerId);
  const club = links.find((r) => {
    const tid = Number(r.teamid);
    const lid = teamLeague.get(tid);
    const t = teamById.get(tid);
    return t && Number(t.gender) === 0 && lid !== undefined && !EXCLUDED_LEAGUES.has(lid) && tid !== 111596;
  });
  return club ?? null;
};

// Pick 2 test clubs: Galatasaray (325) & Real Madrid (243)
const CLUB_A = 325; // Galatasaray
const CLUB_B = 243; // Real Madrid

// Build eligible pool sorted by overall DESC
const pool = [];
const seen = new Set();
for (const link of tplTable.records) {
  const pid = Number(link.playerid);
  const tid = Number(link.teamid);
  if (seen.has(pid)) continue;
  const t = teamById.get(tid);
  const p = playerById.get(pid);
  const lid = teamLeague.get(tid);
  if (!t || !p || lid === undefined) continue;
  if (Number(t.gender) !== 0 || Number(p.gender) !== 0) continue;
  if (!EURO_AND_STAR_LEAGUES.has(lid)) continue;
  const ovr = Number(p.overallrating);
  const minOvr = lid === 39 || lid === 350 ? 80 : 75;
  if (ovr < minOvr) continue;
  seen.add(pid);
  pool.push({
    playerid: pid,
    fromTeamId: tid,
    ovr,
    pos1: Number(p.preferredposition1),
    origJersey: Number(link.jerseynumber),
  });
}
pool.sort((a, b) => b.ovr - a.ovr);

// Select 23 players for a 4-3-3 (F8: [0,3,4,6,7,13,14,15,23,25,27])
const formation = formationsTable.records.find((f) => Number(f.formationid) === 8);
if (!formation) throw new Error('Formation 8 (4-3-3) not found');
const formationPositions = Array.from({ length: 11 }, (_, i) => Number(formation[`position${i}`]));

const posGroup = (pos) => {
  if (pos === 0) return 'GK';
  if (pos >= 1 && pos <= 8) return 'DEF';
  if (pos >= 9 && pos <= 19) return 'MID';
  return 'FWD';
};

const usedIds = new Set();
const pickMatching = (group, preferredFromTeamId = null) => {
  if (preferredFromTeamId !== null) {
    const exact = pool.find((x) => !usedIds.has(x.playerid) && x.fromTeamId === preferredFromTeamId && posGroup(x.pos1) === group);
    if (exact) { usedIds.add(exact.playerid); return exact; }
  }
  const found = pool.find((x) => !usedIds.has(x.playerid) && posGroup(x.pos1) === group);
  if (!found) throw new Error(`Not enough players for group ${group}`);
  usedIds.add(found.playerid);
  return found;
};

// Club A (Galatasaray): deliberately grab Mbappe (231747) from Real Madrid (243)!
const mbappe = pool.find((x) => x.playerid === 231747);
if (!mbappe) throw new Error('Mbappe 231747 not found in eligible pool');
usedIds.add(mbappe.playerid);

const squadA = [
  pickMatching('GK'),
  pickMatching('DEF'),
  pickMatching('DEF'),
  pickMatching('DEF'),
  pickMatching('DEF'),
  pickMatching('MID'),
  pickMatching('MID'),
  pickMatching('MID'),
  pickMatching('FWD'),
  mbappe, // ST from Real Madrid!
  pickMatching('FWD'),
  // 7 subs: 1 GK, 2 DEF, 2 MID, 2 FWD
  pickMatching('GK'),
  pickMatching('DEF'),
  pickMatching('DEF'),
  pickMatching('MID'),
  pickMatching('MID'),
  pickMatching('FWD'),
  pickMatching('FWD'),
  // 5 reserves: 1 DEF, 1 MID, 1 FWD, 2 ANY (also grab 1 Galatasaray player for cross-club test!)
  pickMatching('DEF', CLUB_A),
  pickMatching('MID', CLUB_A),
  pickMatching('FWD', CLUB_A),
  pickMatching('MID'),
  pickMatching('DEF'),
];

// Club B (Real Madrid): deliberately grab at least 1 Galatasaray player into Real Madrid!
const gsStar = pool.find((x) => !usedIds.has(x.playerid) && x.fromTeamId === CLUB_A && posGroup(x.pos1) === 'FWD')
  ?? pool.find((x) => !usedIds.has(x.playerid) && x.fromTeamId === CLUB_A);
if (gsStar) usedIds.add(gsStar.playerid);

const squadB = [
  pickMatching('GK'),
  pickMatching('DEF'),
  pickMatching('DEF'),
  pickMatching('DEF'),
  pickMatching('DEF'),
  pickMatching('MID'),
  pickMatching('MID'),
  pickMatching('MID'),
  pickMatching('FWD'),
  gsStar ?? pickMatching('FWD'),
  pickMatching('FWD'),
  // 7 subs
  pickMatching('GK'),
  pickMatching('DEF'),
  pickMatching('DEF'),
  pickMatching('MID'),
  pickMatching('MID'),
  pickMatching('FWD'),
  pickMatching('FWD'),
  // 5 reserves
  pickMatching('DEF'),
  pickMatching('MID'),
  pickMatching('FWD'),
  pickMatching('MID'),
  pickMatching('DEF'),
];

const drafts = [
  { clubId: CLUB_A, squad: squadA },
  { clubId: CLUB_B, squad: squadB },
];

const allDraftedIds = new Set(drafts.flatMap((d) => d.squad.map((p) => p.playerid)));
const donorClubs = new Set();
for (const d of drafts) {
  for (const p of d.squad) {
    if (p.fromTeamId !== d.clubId) donorClubs.add(p.fromTeamId);
  }
}

console.log('\n=== DRAFT PLAN ===');
for (const d of drafts) {
  const cross = d.squad.filter((p) => p.fromTeamId === (d.clubId === CLUB_A ? CLUB_B : CLUB_A));
  console.log(`Club ${d.clubId} (${teamById.get(d.clubId).teamname}): 23 players, avg OVR=${(d.squad.slice(0, 11).reduce((s, p) => s + p.ovr, 0) / 11).toFixed(1)}, cross-club=${cross.map((p) => p.playerid).join(',')}`);
}

// Helper: move a player directly to Free Agents (111592) — bypasses eafc-db-kit's 52-player cap
// since FC 27's Free Agents pool legitimately holds 241+ players.
const tplVhTable = getTable('teamplayerlinks_vh');
const moveToFreeAgents = (pid, fromClubId) => {
  const link = tplTable.records.find((r) => Number(r.teamid) === fromClubId && Number(r.playerid) === pid);
  if (!link) return;
  link.teamid = FREE_AGENTS_TEAM_ID;
  link.position = 29; // RES
  // Preserve valid jerseynumber (>= field rangeLow, usually 1..99)
  if (!Number.isInteger(Number(link.jerseynumber)) || Number(link.jerseynumber) < 1) {
    link.jerseynumber = 99;
  }
  link.leaguegoals = 0;
  link.leagueappearances = 0;
  link.yellows = 0;
  link.reds = 0;
  link.istopscorer = 0;
  link.isamongtopscorers = 0;
  link.isamongtopscorersinteam = 0;
  link.leaguegoalsprevmatch = 0;
  link.leaguegoalsprevthreematches = 0;
  if (tplVhTable) {
    for (const vr of tplVhTable.records) {
      if (Number(vr.teamid) === fromClubId && Number(vr.playerid) === pid) {
        vr.teamid = FREE_AGENTS_TEAM_ID;
        vr.position = 29;
      }
    }
  }
  if (loansTable) {
    const kept = loansTable.records.filter((l) => Number(l.playerid) !== pid);
    if (kept.length !== loansTable.records.length) {
      // Replace records immutably on table
      loansTable.records = kept;
    }
  }
  // Compact out of the source club's default_teamsheets reserve slots (>= 11)
  const sheet = dtsTable.records.find((r) => Number(r.teamid) === fromClubId);
  if (sheet) {
    const keptSlots = [];
    for (let i = 11; i < 52; i++) {
      const id = Number(sheet[`playerid${i}`]);
      if (id > 0 && id !== pid) keptSlots.push(id);
    }
    for (let i = 11; i < 52; i++) {
      sheet[`playerid${i}`] = keptSlots[i - 11] ?? -1;
    }
  }
};

// Step 1: Make room in destination clubs so `current + 23 <= 52` by moving non-drafted reserve players first
const maxExistingBeforeTransfer = 28;
for (const d of drafts) {
  const currentLinks = tplTable.records.filter((r) => Number(r.teamid) === d.clubId);
  if (currentLinks.length <= maxExistingBeforeTransfer) continue;
  const sheet = dtsTable.records.find((r) => Number(r.teamid) === d.clubId);
  const starterSet = new Set(Array.from({ length: 11 }, (_, i) => Number(sheet[`playerid${i}`])));
  let needToFree = currentLinks.length - maxExistingBeforeTransfer;
  for (const link of currentLinks) {
    if (needToFree <= 0) break;
    const pid = Number(link.playerid);
    if (allDraftedIds.has(pid) || starterSet.has(pid)) continue;
    moveToFreeAgents(pid, d.clubId);
    needToFree--;
  }
}

// Step 2: Transfer all drafted players into their chosen clubs via eafc-db-kit
for (const d of drafts) {
  for (const p of d.squad) {
    if (p.fromTeamId === d.clubId) continue;
    const link = findPrimaryClubLink(p.playerid);
    const fromTid = link ? Number(link.teamid) : p.fromTeamId;
    if (fromTid === d.clubId) continue;
    file.transferPlayer(p.playerid, d.clubId, { fromTeamId: fromTid });
  }
}

// Step 3: Assign unique jersey numbers (1..99, GK prefers 1/13/23), rewrite default_teamsheets, default_mentalities, teams roles
for (const d of drafts) {
  const clubTeam = teamById.get(d.clubId);
  const sheet = dtsTable.records.find((r) => Number(r.teamid) === d.clubId);
  const mentality = dmTable.records.find((m) => Number(m.teamid) === d.clubId);
  const destSet = new Set(d.squad.map((p) => p.playerid));

  // Assign unique jersey numbers across the 23 drafted players
  const usedJerseys = new Set();
  const pickJersey = (p) => {
    if (p.pos1 === 0) {
      for (const n of [1, 13, 23, 25, 30]) {
        if (!usedJerseys.has(n)) { usedJerseys.add(n); return n; }
      }
    }
    if (p.origJersey >= 1 && p.origJersey <= 99 && !usedJerseys.has(p.origJersey)) {
      usedJerseys.add(p.origJersey);
      return p.origJersey;
    }
    for (let n = 2; n <= 99; n++) {
      if (!usedJerseys.has(n)) { usedJerseys.add(n); return n; }
    }
    throw new Error('Ran out of jersey numbers');
  };

  const squadJerseys = new Map();
  for (const p of d.squad) squadJerseys.set(p.playerid, pickJersey(p));

  // Update teamplayerlinks for the 23 drafted players
  d.squad.forEach((p, idx) => {
    const link = tplTable.records.find((r) => Number(r.teamid) === d.clubId && Number(r.playerid) === p.playerid);
    if (!link) throw new Error(`Missing link for drafted player ${p.playerid} at club ${d.clubId}`);
    link.jerseynumber = squadJerseys.get(p.playerid);
    link.position = idx < 11 ? formationPositions[idx] : idx < 18 ? 28 : 29;
  });

  // Rewrite default_teamsheets
  const captainId = d.squad[9].playerid;
  const bestOutfield = d.squad.slice(1, 11).sort((a, b) => b.ovr - a.ovr);
  const kicker = bestOutfield[0].playerid;
  const kicker2 = bestOutfield[1].playerid;
  for (let i = 0; i < 52; i++) {
    sheet[`playerid${i}`] = i < 23 ? d.squad[i].playerid : -1;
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

  // Sync this club's own row in `formations` (mDGw) so it matches `default_mentalities` and `teamplayerlinks`
  const clubFormation = formationsTable.records.find((f) => Number(f.teamid) === d.clubId);
  if (clubFormation) {
    clubFormation.formationname = formation.formationname;
    clubFormation.relativeformationid = formation.formationid;
    clubFormation.formationfullnameid = formation.formationfullnameid;
    clubFormation.formationaudioid = formation.formationaudioid;
    clubFormation.defenders = formation.defenders;
    clubFormation.midfielders = formation.midfielders;
    clubFormation.attackers = formation.attackers;
    clubFormation.offensiverating = formation.offensiverating;
    for (let i = 0; i < 11; i++) {
      clubFormation[`position${i}`] = formation[`position${i}`];
      clubFormation[`offset${i}x`] = formation[`offset${i}x`];
      clubFormation[`offset${i}y`] = formation[`offset${i}y`];
      clubFormation[`pos${i}role`] = formation[`pos${i}role`];
    }
  }

  // Rewrite default_mentalities for this club
  if (mentality) {
    mentality.sourceformationid = formation.formationid;
    mentality.formationaudioid = formation.formationaudioid;
    mentality.formationfullnameid = formation.formationfullnameid;
    for (let i = 0; i < 11; i++) {
      mentality[`playerid${i}`] = d.squad[i].playerid;
      mentality[`position${i}`] = formation[`position${i}`];
      mentality[`offset${i}x`] = formation[`offset${i}x`];
      mentality[`offset${i}y`] = formation[`offset${i}y`];
      mentality[`pos${i}role`] = formation[`pos${i}role`];
    }
  }

  // Rewrite team roles (leave throwers & cksupport as 0 so FC 27 auto-assigns them cleanly)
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

  // Move all remaining original non-drafted players on this club directly to Free Agents (111592)
  const remainingOriginal = tplTable.records
    .filter((r) => Number(r.teamid) === d.clubId && !destSet.has(Number(r.playerid)))
    .map((r) => Number(r.playerid));
  for (const pid of remainingOriginal) {
    moveToFreeAgents(pid, d.clubId);
  }
}

// Step 4: Donor club crash protection (< 18 total or < 1 GK -> pull lowest-OVR Free Agents)
const chosenClubs = new Set(drafts.map((d) => d.clubId));
let donorTopUps = 0;
for (const donorId of donorClubs) {
  if (chosenClubs.has(donorId) || donorId === FREE_AGENTS_TEAM_ID) continue;
  const getClubLinks = () => tplTable.records.filter((r) => Number(r.teamid) === donorId);
  const countGks = (links) => links.filter((r) => Number(playerById.get(Number(r.playerid))?.preferredposition1) === 0).length;

  const getFaCandidates = (onlyGk) => tplTable.records
    .filter((r) => Number(r.teamid) === FREE_AGENTS_TEAM_ID)
    .map((r) => ({ pid: Number(r.playerid), p: playerById.get(Number(r.playerid)) }))
    .filter((x) => x.p && Number(x.p.gender) === 0 && !allDraftedIds.has(x.pid))
    .filter((x) => !onlyGk || Number(x.p.preferredposition1) === 0)
    .sort((a, b) => Number(a.p.overallrating) - Number(b.p.overallrating));

  while (countGks(getClubLinks()) < 1) {
    const gk = getFaCandidates(true)[0];
    if (!gk) break;
    file.transferPlayer(gk.pid, donorId, { fromTeamId: FREE_AGENTS_TEAM_ID });
    donorTopUps++;
  }
  while (getClubLinks().length < 18) {
    const filler = getFaCandidates(false)[0];
    if (!filler) break;
    file.transferPlayer(filler.pid, donorId, { fromTeamId: FREE_AGENTS_TEAM_ID });
    donorTopUps++;
  }
}
console.log('Donor club top-ups:', donorTopUps);

// Step 4b: Donor Club Role Integrity Sanitizer
// Ensure NO donor/modified club retains a dangling role ID (e.g. freekicktakerid)
// pointing to a player who was transferred out of that club.
const ROLE_FIELDS = [
  'captainid',
  'penaltytakerid',
  'freekicktakerid',
  'leftfreekicktakerid',
  'rightfreekicktakerid',
  'longkicktakerid',
  'leftcornerkicktakerid',
  'rightcornerkicktakerid',
];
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
];
const FREE_AGENT_IDS = new Set([111592, 131368, 131680]);
let sanitizedRoles = 0;
for (const donorId of donorClubs) {
  if (chosenClubs.has(donorId) || FREE_AGENT_IDS.has(donorId)) continue;
  const team = teamById.get(donorId);
  const sheet = dtsTable.records.find((r) => Number(r.teamid) === donorId);
  const links = tplTable.records.filter((r) => Number(r.teamid) === donorId);
  const memberIds = new Set(links.map((r) => Number(r.playerid)));
  if (memberIds.size === 0) continue;

  const starterIds = sheet
    ? Array.from({ length: 11 }, (_, i) => Number(sheet[`playerid${i}`])).filter((id) => id > 0 && memberIds.has(id))
    : [];
  const candidatePool = (starterIds.length > 0 ? starterIds : [...memberIds])
    .map((pid) => ({ pid, p: playerById.get(pid) }))
    .filter((x) => x.p)
    .sort((a, b) => {
      const aGk = Number(a.p.preferredposition1) === 0 ? 1 : 0;
      const bGk = Number(b.p.preferredposition1) === 0 ? 1 : 0;
      if (aGk !== bGk) return aGk - bGk; // prefer outfield players
      return Number(b.p.overallrating) - Number(a.p.overallrating);
    });
  const fallbackPlayerId = candidatePool[0]?.pid ?? [...memberIds][0];

  if (team) {
    for (const field of ROLE_FIELDS) {
      const val = Number(team[field]);
      if (val > 0 && !memberIds.has(val)) {
        team[field] = fallbackPlayerId;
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
    for (const field of ROLE_FIELDS) {
      const val = Number(sheet[field]);
      if (val > 0 && !memberIds.has(val)) {
        sheet[field] = fallbackPlayerId;
        sanitizedRoles++;
      }
    }
  }
}
console.log('Sanitized dangling donor role references:', sanitizedRoles);

// Set unique display name in FBCHUNKS header
const editedFile = { ...file, inGameName: 'OPD_02' };

// Serialize strictly in-place: keeps full capacity * recordSize allocations,
// preserves 0x100 primary-key trailers (sfEQ/OMpg/EXJD), keeps all 82 table offsets
// unchanged, recomputes CRC-32/MPEG-2, and patches ONLY SaveType_Squads +16..+24.
const sourceBytes = await fs.readFile(sourcePath);
const dbOffset = db.offset;
const serialized = serializeFc27SquadInPlace(sourceBytes, editedFile);
const outBuf = Buffer.from(serialized);

// Strict binary verification across header, all 82 tables, 0x100 trailers, and tail
if (outBuf.byteLength !== sourceBytes.byteLength) {
  throw new Error(`File size changed: source=${sourceBytes.byteLength}, out=${outBuf.byteLength}`);
}

const headerDiffs = [];
for (let i = 0; i < dbOffset; i++) {
  if (sourceBytes[i] !== outBuf[i]) {
    const start = i;
    while (i < dbOffset && sourceBytes[i] !== outBuf[i]) i++;
    headerDiffs.push({
      range: `${start}..${i}`,
      from: sourceBytes.subarray(start, i).toString('hex'),
      to: outBuf.subarray(start, i).toString('hex'),
    });
  }
}
console.log('\nHeader diffs (0..' + dbOffset + '):', JSON.stringify(headerDiffs, null, 2));

const parseTableLayout = (buf) => {
  const dbLen = buf.readUInt32LE(dbOffset + 8);
  const tc = buf.readUInt32LE(dbOffset + 16);
  const dirEnd = dbOffset + 24 + tc * 8;
  const base = dirEnd + 4;
  const entries = [];
  for (let i = 0; i < tc; i++) {
    entries.push({
      i,
      sn: buf.subarray(dbOffset + 24 + i * 8, dbOffset + 28 + i * 8).toString('latin1'),
      off: base + buf.readUInt32LE(dbOffset + 28 + i * 8),
    });
  }
  entries.sort((a, b) => a.off - b.off);
  return {
    dbLen,
    tc,
    dbHeaderCrcOk: buf.readUInt32LE(dbOffset + 20) === crc32Mpeg2(buf.subarray(dbOffset, dbOffset + 20)),
    dbDirCrcOk: buf.readUInt32LE(dirEnd) === crc32Mpeg2(buf.subarray(dbOffset + 24, dirEnd)),
    tables: entries.map((e, idx) => {
      const end = idx === entries.length - 1 ? dbOffset + dbLen : entries[idx + 1].off;
      const recSize = buf.readUInt32LE(e.off + 4);
      const strLen = buf.readUInt32LE(e.off + 12);
      const cap = buf.readUInt16LE(e.off + 16);
      const wr = buf.readUInt16LE(e.off + 18);
      const nf = buf.readUInt8(e.off + 24);
      const trailerStart = e.off + 36 + nf * 16 + cap * recSize + strLen;
      return {
        sn: e.sn,
        off: e.off,
        len: end - e.off,
        cap,
        wr,
        trailer: buf.subarray(trailerStart, end - 4),
        hCrcOk: buf.readUInt32LE(e.off + 32) === crc32Mpeg2(buf.subarray(e.off, e.off + 32)),
        bCrcOk: buf.readUInt32LE(end - 4) === crc32Mpeg2(buf.subarray(e.off + 36, end - 4)),
      };
    }),
  };
};

const srcLayout = parseTableLayout(sourceBytes);
const outLayout = parseTableLayout(outBuf);
if (!outLayout.dbHeaderCrcOk || !outLayout.dbDirCrcOk) {
  throw new Error(`DB CRC failed: header=${outLayout.dbHeaderCrcOk}, dir=${outLayout.dbDirCrcOk}`);
}
let offsetShifts = 0;
let lenChanges = 0;
let trailerChanges = 0;
let hCrcPass = 0;
let bCrcPass = 0;
const modifiedTableSummary = [];
for (let i = 0; i < srcLayout.tables.length; i++) {
  const s = srcLayout.tables[i];
  const o = outLayout.tables[i];
  if (s.off !== o.off) offsetShifts++;
  if (s.len !== o.len) lenChanges++;
  if (s.trailer.compare(o.trailer) !== 0) trailerChanges++;
  if (o.hCrcOk) hCrcPass++;
  if (o.bCrcOk) bCrcPass++;
  if (sourceBytes.subarray(s.off, s.off + s.len).compare(outBuf.subarray(o.off, o.off + o.len)) !== 0) {
    modifiedTableSummary.push({ sn: s.sn, off: o.off, len: o.len, cap: o.cap, wrBefore: s.wr, wrAfter: o.wr, trailerBytes: o.trailer.length, hCrcOk: o.hCrcOk, bCrcOk: o.bCrcOk });
  }
}
const tailDiff = sourceBytes.subarray(dbOffset + srcLayout.dbLen).compare(outBuf.subarray(dbOffset + outLayout.dbLen));
console.log('In-place binary audit:', {
  tableCount: outLayout.tc,
  dbHeaderCrcOk: outLayout.dbHeaderCrcOk,
  dbDirCrcOk: outLayout.dbDirCrcOk,
  hCrcPass: `${hCrcPass}/${outLayout.tc}`,
  bCrcPass: `${bCrcPass}/${outLayout.tc}`,
  offsetShifts,
  lenChanges,
  trailerChanges,
  tailIdentical: tailDiff === 0,
  modifiedTables: modifiedTableSummary,
});
if (offsetShifts || lenChanges || trailerChanges || hCrcPass !== outLayout.tc || bCrcPass !== outLayout.tc || tailDiff !== 0) {
  throw new Error('In-place binary audit FAILED!');
}

// Atomic write to .tmp -> verify re-read -> rename to Squads_OPD_01
await fs.rm(outTmpPath, { force: true });
await fs.rm(outPath, { force: true });
await fs.writeFile(outTmpPath, outBuf);
console.log('Wrote tmp:', { path: outTmpPath, byteLength: outBuf.byteLength });

// Verify re-read back cleanly!
const verify = await readEaFile(outTmpPath, { version: 'FC 27', kind: 'squad' });
const vDb = verify.databases[0];
const vTpl = vDb.tables.find((t) => t.name === 'teamplayerlinks').records;
const vDts = vDb.tables.find((t) => t.name === 'default_teamsheets').records;
const vDm = vDb.tables.find((t) => t.name === 'default_mentalities').records;
const vTeams = vDb.tables.find((t) => t.name === 'teams').records;
const vFormations = vDb.tables.find((t) => t.name === 'formations').records;

console.log('\n=== VERIFY RE-READ ===');
console.log({
  inGameName: verify.inGameName,
  warnings: verify.warnings.length,
  metadataComplete: verify.metadataComplete,
  managersCount: managersTable.records.length,
});
for (const d of drafts) {
  const links = vTpl.filter((r) => Number(r.teamid) === d.clubId);
  const linkIds = new Set(links.map((r) => Number(r.playerid)));
  const jerseys = new Set(links.map((r) => Number(r.jerseynumber)));
  const sheet = vDts.find((r) => Number(r.teamid) === d.clubId);
  const ment = vDm.find((r) => Number(r.teamid) === d.clubId);
  const form = vFormations.find((r) => Number(r.teamid) === d.clubId);
  const team = vTeams.find((r) => Number(r.teamid) === d.clubId);
  const sheetIds = Array.from({ length: 52 }, (_, i) => Number(sheet[`playerid${i}`])).filter((x) => x > 0);
  const danglingSheet = sheetIds.filter((id) => !linkIds.has(id));
  const danglingMent = Array.from({ length: 11 }, (_, i) => Number(ment[`playerid${i}`])).filter((id) => !linkIds.has(id));
  const formationSynced =
    !!form &&
    Number(form.formationfullnameid) === Number(ment.formationfullnameid) &&
    Number(form.formationaudioid) === Number(ment.formationaudioid) &&
    Array.from({ length: 11 }, (_, i) => i).every(
      (i) =>
        Number(form[`position${i}`]) === Number(ment[`position${i}`]) &&
        Number(form[`pos${i}role`]) === Number(ment[`pos${i}role`]),
    );
  const hasMbappe = linkIds.has(231747);
  console.log({
    club: `${d.clubId} (${team.teamname})`,
    squadCount: links.length,
    uniqueJerseys: jerseys.size,
    sheetSlots: sheetIds.length,
    danglingSheet: danglingSheet.length,
    danglingMent: danglingMent.length,
    formationSynced,
    captainInSquad: linkIds.has(Number(team.captainid)),
    cksupport1: Number(team.cksupport1),
    hasMbappe,
  });
  if (links.length !== 23 || jerseys.size !== 23 || danglingSheet.length > 0 || danglingMent.length > 0 || !formationSynced) {
    throw new Error(`Verification FAILED for club ${d.clubId}!`);
  }
}

// Global cross-team integrity audit across ALL non-Free-Agent clubs
const vLinksByTeam = new Map();
for (const r of vTpl) {
  const tid = Number(r.teamid);
  if (!vLinksByTeam.has(tid)) vLinksByTeam.set(tid, new Set());
  vLinksByTeam.get(tid).add(Number(r.playerid));
}
const auditedTeams = new Set([...chosenClubs, ...donorClubs]);
const globalIssues = [];
for (const tm of vTeams) {
  const tid = Number(tm.teamid);
  if (!auditedTeams.has(tid) || FREE_AGENT_IDS.has(tid)) continue;
  const members = vLinksByTeam.get(tid);
  if (!members || members.size === 0) continue;
  const sheet = vDts.find((r) => Number(r.teamid) === tid);
  const ment = vDm.find((r) => Number(r.teamid) === tid);
  for (const field of ROLE_FIELDS) {
    const tv = Number(tm[field]);
    if (tv > 0 && !members.has(tv)) globalIssues.push(`T${tid}.teams.${field}=${tv}`);
    if (sheet) {
      const sv = Number(sheet[field]);
      if (sv > 0 && !members.has(sv)) globalIssues.push(`T${tid}.sheet.${field}=${sv}`);
    }
  }
  for (const field of SUPPORT_ROLE_FIELDS) {
    const tv = Number(tm[field]);
    if (tv > 0 && !members.has(tv)) globalIssues.push(`T${tid}.teams.${field}=${tv}`);
  }
  if (sheet) {
    for (let i = 0; i < 52; i++) {
      const pid = Number(sheet[`playerid${i}`]);
      if (pid > 0 && !members.has(pid)) globalIssues.push(`T${tid}.sheet.playerid${i}=${pid}`);
    }
  }
  if (ment) {
    for (let i = 0; i < 11; i++) {
      const pid = Number(ment[`playerid${i}`]);
      if (pid > 0 && !members.has(pid)) globalIssues.push(`T${tid}.ment.playerid${i}=${pid}`);
    }
  }
}
console.log('Global non-FA integrity issues:', globalIssues.length, globalIssues.slice(0, 10));
if (globalIssues.length > 0) {
  throw new Error(`Global role/sheet integrity audit FAILED (${globalIssues.length} issues)!`);
}

await fs.rename(outTmpPath, outPath);
const finalOut = await sha256Of(outPath);
const afterSource = await sha256Of(sourcePath);

console.log('\n=== FINAL ARTIFACTS ===');
console.log(`${outFileName}:`, { path: outPath, ...finalOut });
console.log('Source AFTER: ', afterSource);
if (beforeSource.sha256 !== afterSource.sha256) {
  throw new Error('CRITICAL: Source file changed!!');
}
console.log('SOURCE UNTOUCHED: OK');
