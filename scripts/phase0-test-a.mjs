import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readEaFile } from 'eafc-db-kit';
import { crc32Mpeg2, serializeFc27SquadInPlace } from '../src/main/services/fc27BinaryWriter.ts';

const settingsDir = path.join(process.env.LOCALAPPDATA ?? '', 'EA SPORTS FC 27', 'settings');
const sourcePath = path.join(settingsDir, 'Squads20261230174447482');
const outFileName = 'Squads_OPD_91';
const outTmpPath = path.join(settingsDir, `${outFileName}.tmp`);
const outPath = path.join(settingsDir, outFileName);

const FREE_AGENTS_TEAM_ID = 111592;
const FREE_AGENT_IDS = new Set([111592, 131368, 131680]);
const EXCLUDED_LEAGUES = new Set([78, 111, 382, 383, 2000, 2028, 2092, 2136, 2215, 2216, 2218, 2221, 2222, 2226, 2240, 2255, 2260, 2261, 2262, 2263]);
const EURO_AND_STAR_LEAGUES = new Set([
  1, 4, 10, 13, 14, 16, 17, 19, 20, 31, 32, 39, 41, 50, 53, 54, 56, 60, 61, 65, 66, 68, 80, 189, 308, 330, 350, 2076,
]);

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

const sha256Of = async (filePath) => {
  const b = await fs.readFile(filePath);
  return { byteLength: b.byteLength, sha256: createHash('sha256').update(b).digest('hex') };
};

const beforeSource = await sha256Of(sourcePath);
console.log('Source (BASE1) BEFORE:', beforeSource);

const file = await readEaFile(sourcePath, { version: 'FC 27', kind: 'squad' });
const db = file.databases[0];
const getTable = (name) => db.tables.find((t) => t.name === name);

const playersTable = getTable('players');
const teamsTable = getTable('teams');
const ltlTable = getTable('leagueteamlinks');
const tplTable = getTable('teamplayerlinks');
const tplVhTable = getTable('teamplayerlinks_vh');
const dtsTable = getTable('default_teamsheets');
const dmTable = getTable('default_mentalities');
const formationsTable = getTable('formations');
const loansTable = getTable('playerloans');

const teamById = new Map(teamsTable.records.map((t) => [Number(t.teamid), t]));
const playerById = new Map(playersTable.records.map((p) => [Number(p.playerid), p]));
const teamLeague = new Map(ltlTable.records.map((r) => [Number(r.teamid), Number(r.leagueid)]));
const loanedPids = new Set((loansTable?.records ?? []).map((l) => Number(l.playerid)));

console.log('Loaned players excluded from draft/donor moves:', loanedPids.size);

const findPrimaryClubLink = (playerId) => {
  const links = tplTable.records.filter((r) => Number(r.playerid) === playerId);
  return (
    links.find((r) => {
      const tid = Number(r.teamid);
      const lid = teamLeague.get(tid);
      const t = teamById.get(tid);
      return t && Number(t.gender) === 0 && lid !== undefined && !EXCLUDED_LEAGUES.has(lid) && tid !== 111596;
    }) ?? null
  );
};

const CLUB_A = 325; // Galatasaray (native 4-2-3-1)
const CLUB_B = 243; // Real Madrid (native 4-2-1-3)

// Eligible pool EXCLUDING any loaned player so `playerloans` (ZrAO) stays 100% untouched!
const pool = [];
const seen = new Set();
for (const link of tplTable.records) {
  const pid = Number(link.playerid);
  const tid = Number(link.teamid);
  if (seen.has(pid) || loanedPids.has(pid)) continue;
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

const posGroup = (pos) => {
  if (pos === 0) return 'GK';
  if (pos >= 1 && pos <= 8) return 'DEF';
  if (pos >= 9 && pos <= 19) return 'MID';
  return 'FWD';
};

// Inspect native formations for both clubs (do NOT modify `formations` table!)
const nativeFormA = formationsTable.records.find((f) => Number(f.teamid) === CLUB_A);
const nativeFormB = formationsTable.records.find((f) => Number(f.teamid) === CLUB_B);
if (!nativeFormA || !nativeFormB) throw new Error('Native formation missing for GS or RM');

const nativePosA = Array.from({ length: 11 }, (_, i) => Number(nativeFormA[`position${i}`]));
const nativePosB = Array.from({ length: 11 }, (_, i) => Number(nativeFormB[`position${i}`]));
console.log('Native GS formation:', nativeFormA.formationname, nativePosA);
console.log('Native RM formation:', nativeFormB.formationname, nativePosB);

// Check if GS or RM currently have any loaned original players
const gsLoans = tplTable.records.filter((r) => Number(r.teamid) === CLUB_A && loanedPids.has(Number(r.playerid)));
const rmLoans = tplTable.records.filter((r) => Number(r.teamid) === CLUB_B && loanedPids.has(Number(r.playerid)));
console.log('Original loaned players on GS:', gsLoans.map((r) => r.playerid), 'on RM:', rmLoans.map((r) => r.playerid));

const usedIds = new Set();
const pickMatching = (group, preferredFromTeamId = null) => {
  if (preferredFromTeamId !== null) {
    const exact = pool.find((x) => !usedIds.has(x.playerid) && x.fromTeamId === preferredFromTeamId && posGroup(x.pos1) === group);
    if (exact) {
      usedIds.add(exact.playerid);
      return exact;
    }
  }
  const found = pool.find((x) => !usedIds.has(x.playerid) && posGroup(x.pos1) === group);
  if (!found) throw new Error(`Not enough players for group ${group}`);
  usedIds.add(found.playerid);
  return found;
};

const pickForFormation = (positions, forcedStarter = null, preferredTeamForRes = null) => {
  const xi = [];
  for (let i = 0; i < 11; i++) {
    if (forcedStarter && i === 10) {
      xi.push(forcedStarter);
      continue;
    }
    xi.push(pickMatching(posGroup(positions[i])));
  }
  // 12 bench slots (all marked SUB=28 to match FC 27's 23-man club convention!)
  const bench = [
    pickMatching('GK'),
    pickMatching('DEF'),
    pickMatching('DEF'),
    pickMatching('MID'),
    pickMatching('MID'),
    pickMatching('FWD'),
    pickMatching('FWD'),
    pickMatching('DEF', preferredTeamForRes),
    pickMatching('MID', preferredTeamForRes),
    pickMatching('FWD', preferredTeamForRes),
    pickMatching('MID'),
    pickMatching('DEF'),
  ];
  return [...xi, ...bench];
};

const mbappe = pool.find((x) => x.playerid === 231747);
if (!mbappe) throw new Error('Mbappe 231747 not found in eligible non-loan pool');
usedIds.add(mbappe.playerid);

const squadA = pickForFormation(nativePosA, mbappe, CLUB_A);
const gsStar = pool.find((x) => !usedIds.has(x.playerid) && x.fromTeamId === CLUB_A && posGroup(x.pos1) === 'FWD')
  ?? pool.find((x) => !usedIds.has(x.playerid) && x.fromTeamId === CLUB_A);
if (gsStar) usedIds.add(gsStar.playerid);
const squadB = pickForFormation(nativePosB, gsStar ?? null, null);

const drafts = [
  { clubId: CLUB_A, squad: squadA, positions: nativePosA },
  { clubId: CLUB_B, squad: squadB, positions: nativePosB },
];

const allDraftedIds = new Set(drafts.flatMap((d) => d.squad.map((p) => p.playerid)));
const donorClubs = new Set();
for (const d of drafts) {
  for (const p of d.squad) {
    if (p.fromTeamId !== d.clubId) donorClubs.add(p.fromTeamId);
  }
}

// Helper: move player to Free Agents (111592) WITHOUT touching `playerloans` (`ZrAO`)!
const moveToFreeAgentsKeepLoans = (pid, fromClubId) => {
  const link = tplTable.records.find((r) => Number(r.teamid) === fromClubId && Number(r.playerid) === pid);
  if (!link) return;
  link.teamid = FREE_AGENTS_TEAM_ID;
  link.position = 29;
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

// Step 1: Make room in destination clubs so `current + 23 <= 52`
for (const d of drafts) {
  const currentLinks = tplTable.records.filter((r) => Number(r.teamid) === d.clubId);
  if (currentLinks.length <= 28) continue;
  const sheet = dtsTable.records.find((r) => Number(r.teamid) === d.clubId);
  const starterSet = new Set(Array.from({ length: 11 }, (_, i) => Number(sheet[`playerid${i}`])));
  let needToFree = currentLinks.length - 28;
  for (const link of currentLinks) {
    if (needToFree <= 0) break;
    const pid = Number(link.playerid);
    if (allDraftedIds.has(pid) || starterSet.has(pid)) continue;
    moveToFreeAgentsKeepLoans(pid, d.clubId);
    needToFree--;
  }
}

// Step 2: Transfer drafted (non-loan) players via eafc-db-kit
for (const d of drafts) {
  for (const p of d.squad) {
    if (p.fromTeamId === d.clubId) continue;
    const link = findPrimaryClubLink(p.playerid);
    const fromTid = link ? Number(link.teamid) : p.fromTeamId;
    if (fromTid === d.clubId) continue;
    file.transferPlayer(p.playerid, d.clubId, { fromTeamId: fromTid });
  }
}

// Step 3: Assign unique jerseys, ALL 12 bench players as SUB(28), update default_teamsheets,
// ONLY playerid0..10 in default_mentalities (keep native geometry/roles/sourceformationid!),
// and update teams role IDs. Do NOT touch `formations`!
for (const d of drafts) {
  const clubTeam = teamById.get(d.clubId);
  const sheet = dtsTable.records.find((r) => Number(r.teamid) === d.clubId);
  const mentality = dmTable.records.find((m) => Number(m.teamid) === d.clubId);
  const destSet = new Set(d.squad.map((p) => p.playerid));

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

  d.squad.forEach((p, idx) => {
    const link = tplTable.records.find((r) => Number(r.teamid) === d.clubId && Number(r.playerid) === p.playerid);
    if (!link) throw new Error(`Missing link for drafted player ${p.playerid} at club ${d.clubId}`);
    link.jerseynumber = pickJersey(p);
    // KEY TEST_A FIX: match FC 27 23-man club convention (11 starters + 12 SUB=28!)
    link.position = idx < 11 ? d.positions[idx] : 28;
  });

  const captainId = d.squad[10].playerid;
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

  // ONLY update playerid0..10 in default_mentalities (leave native geometry, roles, sourceformationid untouched!)
  if (mentality) {
    for (let i = 0; i < 11; i++) {
      mentality[`playerid${i}`] = d.squad[i].playerid;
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

  const remainingOriginal = tplTable.records
    .filter((r) => Number(r.teamid) === d.clubId && !destSet.has(Number(r.playerid)))
    .map((r) => Number(r.playerid));
  for (const pid of remainingOriginal) {
    moveToFreeAgentsKeepLoans(pid, d.clubId);
  }
}

// Step 4: Donor club crash protection (< 18 total or < 1 GK -> pull lowest-OVR non-loan Free Agents)
const chosenClubs = new Set(drafts.map((d) => d.clubId));
let donorTopUps = 0;
for (const donorId of donorClubs) {
  if (chosenClubs.has(donorId) || FREE_AGENT_IDS.has(donorId)) continue;
  const getClubLinks = () => tplTable.records.filter((r) => Number(r.teamid) === donorId);
  const countGks = (links) => links.filter((r) => Number(playerById.get(Number(r.playerid))?.preferredposition1) === 0).length;
  const getFaCandidates = (onlyGk) => tplTable.records
    .filter((r) => Number(r.teamid) === FREE_AGENTS_TEAM_ID)
    .map((r) => ({ pid: Number(r.playerid), p: playerById.get(Number(r.playerid)) }))
    .filter((x) => x.p && Number(x.p.gender) === 0 && !allDraftedIds.has(x.pid) && !loanedPids.has(x.pid))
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

// Step 4b: Sanitize dangling role references on donor clubs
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
  const fallbackPlayerId = (starterIds.length > 0 ? starterIds : [...memberIds])
    .map((pid) => ({ pid, p: playerById.get(pid) }))
    .filter((x) => x.p)
    .sort((a, b) => {
      const aGk = Number(a.p.preferredposition1) === 0 ? 1 : 0;
      const bGk = Number(b.p.preferredposition1) === 0 ? 1 : 0;
      if (aGk !== bGk) return aGk - bGk;
      return Number(b.p.overallrating) - Number(a.p.overallrating);
    })[0]?.pid ?? [...memberIds][0];

  if (team) {
    for (const field of ROLE_FIELDS) {
      const val = Number(team[field]);
      if (val > 0 && !memberIds.has(val)) { team[field] = fallbackPlayerId; sanitizedRoles++; }
    }
    for (const field of SUPPORT_ROLE_FIELDS) {
      const val = Number(team[field]);
      if (val > 0 && !memberIds.has(val)) { team[field] = 0; sanitizedRoles++; }
    }
  }
  if (sheet) {
    for (const field of ROLE_FIELDS) {
      const val = Number(sheet[field]);
      if (val > 0 && !memberIds.has(val)) { sheet[field] = fallbackPlayerId; sanitizedRoles++; }
    }
  }
}
console.log('Sanitized dangling donor roles:', sanitizedRoles);

// Serialize strictly in-place as TEST_A
const sourceBytes = await fs.readFile(sourcePath);
const dbOffset = db.offset;
const serialized = serializeFc27SquadInPlace(sourceBytes, { ...file, inGameName: 'TEST_A' });
const outBuf = Buffer.from(serialized);

// Verify ALL 82 tables: offset, length, trailer, CRC, and confirm ZrAO & mDGw UNMODIFIED!
const parseLayout = (buf) => {
  const dbLen = buf.readUInt32LE(dbOffset + 8);
  const tc = buf.readUInt32LE(dbOffset + 16);
  const dirEnd = dbOffset + 24 + tc * 8;
  const base = dirEnd + 4;
  const entries = [];
  for (let i = 0; i < tc; i++) {
    entries.push({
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
        wr,
        trailer: buf.subarray(trailerStart, end - 4),
        hCrcOk: buf.readUInt32LE(e.off + 32) === crc32Mpeg2(buf.subarray(e.off, e.off + 32)),
        bCrcOk: buf.readUInt32LE(end - 4) === crc32Mpeg2(buf.subarray(e.off + 36, end - 4)),
      };
    }),
  };
};

const sL = parseLayout(sourceBytes);
const oL = parseLayout(outBuf);
const modifiedTables = [];
let offsetShifts = 0, lenChanges = 0, trailerChanges = 0, hPass = 0, bPass = 0;
for (let i = 0; i < sL.tables.length; i++) {
  const s = sL.tables[i], o = oL.tables[i];
  if (s.off !== o.off) offsetShifts++;
  if (s.len !== o.len) lenChanges++;
  if (s.trailer.compare(o.trailer) !== 0) trailerChanges++;
  if (o.hCrcOk) hPass++;
  if (o.bCrcOk) bPass++;
  if (sourceBytes.subarray(s.off, s.off + s.len).compare(outBuf.subarray(o.off, o.off + o.len)) !== 0) {
    modifiedTables.push(`${s.sn}(wr:${s.wr}->${o.wr})`);
  }
}
console.log('\nTEST_A binary audit:', {
  dbHeaderCrcOk: oL.dbHeaderCrcOk,
  dbDirCrcOk: oL.dbDirCrcOk,
  hPass: `${hPass}/${oL.tc}`,
  bPass: `${bPass}/${oL.tc}`,
  offsetShifts,
  lenChanges,
  trailerChanges,
  modifiedTables,
});
if (modifiedTables.some((m) => m.startsWith('ZrAO') || m.startsWith('mDGw'))) {
  throw new Error(`CRITICAL: ZrAO or mDGw was unexpectedly modified: ${modifiedTables.join(', ')}`);
}
if (!oL.dbHeaderCrcOk || !oL.dbDirCrcOk || hPass !== oL.tc || bPass !== oL.tc || offsetShifts || lenChanges || trailerChanges) {
  throw new Error('TEST_A binary audit FAILED!');
}

const headerDiffs = [];
for (let i = 0; i < dbOffset; i++) {
  if (sourceBytes[i] !== outBuf[i]) {
    const start = i;
    while (i < dbOffset && sourceBytes[i] !== outBuf[i]) i++;
    headerDiffs.push({ range: `${start}..${i}`, from: sourceBytes.subarray(start, i).toString('hex'), to: outBuf.subarray(start, i).toString('hex') });
  }
}
console.log('Header diffs:', headerDiffs);

await fs.rm(outTmpPath, { force: true });
await fs.rm(outPath, { force: true });
await fs.writeFile(outTmpPath, outBuf);

// Re-read verification
const verify = await readEaFile(outTmpPath, { version: 'FC 27', kind: 'squad' });
const vDb = verify.databases[0];
const vTpl = vDb.tables.find((t) => t.name === 'teamplayerlinks').records;
const vDts = vDb.tables.find((t) => t.name === 'default_teamsheets').records;
const vDm = vDb.tables.find((t) => t.name === 'default_mentalities').records;
const vTeams = vDb.tables.find((t) => t.name === 'teams').records;

console.log('\n=== VERIFY RE-READ ===', { inGameName: verify.inGameName, warnings: verify.warnings.length });
for (const d of drafts) {
  const links = vTpl.filter((r) => Number(r.teamid) === d.clubId);
  const linkIds = new Set(links.map((r) => Number(r.playerid)));
  const subCount = links.filter((r) => Number(r.position) === 28).length;
  const resCount = links.filter((r) => Number(r.position) === 29).length;
  const sheet = vDts.find((r) => Number(r.teamid) === d.clubId);
  const ment = vDm.find((r) => Number(r.teamid) === d.clubId);
  const team = vTeams.find((r) => Number(r.teamid) === d.clubId);
  const jerseys = new Set(links.map((r) => Number(r.jerseynumber)));
  const danglingSheet = Array.from({ length: 52 }, (_, i) => Number(sheet[`playerid${i}`])).filter((id) => id > 0 && !linkIds.has(id)).length;
  const danglingMent = Array.from({ length: 11 }, (_, i) => Number(ment[`playerid${i}`])).filter((id) => id > 0 && !linkIds.has(id)).length;
  console.log({
    club: `${d.clubId} (${team.teamname})`,
    total: links.length,
    subs28: subCount,
    res29: resCount,
    uniqueJerseys: jerseys.size,
    danglingSheet,
    danglingMent,
    hasMbappe: linkIds.has(231747),
  });
  if (links.length !== 23 || subCount !== 12 || resCount !== 0 || jerseys.size !== 23 || danglingSheet > 0 || danglingMent > 0) {
    throw new Error(`TEST_A verification failed for club ${d.clubId}`);
  }
}

// Check chosen + donor clubs cross-team role integrity
const vLinksByTeam = new Map();
for (const r of vTpl) {
  const tid = Number(r.teamid);
  if (!vLinksByTeam.has(tid)) vLinksByTeam.set(tid, new Set());
  vLinksByTeam.get(tid).add(Number(r.playerid));
}
const issues = [];
for (const tid of new Set([...chosenClubs, ...donorClubs])) {
  if (FREE_AGENT_IDS.has(tid)) continue;
  const members = vLinksByTeam.get(tid);
  if (!members || members.size === 0) continue;
  const tm = vTeams.find((r) => Number(r.teamid) === tid);
  const sh = vDts.find((r) => Number(r.teamid) === tid);
  const mt = vDm.find((r) => Number(r.teamid) === tid);
  for (const field of ROLE_FIELDS) {
    if (tm && Number(tm[field]) > 0 && !members.has(Number(tm[field]))) issues.push(`T${tid}.teams.${field}=${tm[field]}`);
    if (sh && Number(sh[field]) > 0 && !members.has(Number(sh[field]))) issues.push(`T${tid}.sheet.${field}=${sh[field]}`);
  }
  for (const field of SUPPORT_ROLE_FIELDS) {
    if (tm && Number(tm[field]) > 0 && !members.has(Number(tm[field]))) issues.push(`T${tid}.teams.${field}=${tm[field]}`);
  }
  if (sh) for (let i = 0; i < 52; i++) {
    const pid = Number(sh[`playerid${i}`]);
    if (pid > 0 && !members.has(pid)) issues.push(`T${tid}.sheet.playerid${i}=${pid}`);
  }
  if (mt) for (let i = 0; i < 11; i++) {
    const pid = Number(mt[`playerid${i}`]);
    if (pid > 0 && !members.has(pid)) issues.push(`T${tid}.ment.playerid${i}=${pid}`);
  }
}
console.log('Chosen+donor integrity issues:', issues.length, issues.slice(0, 10));
if (issues.length > 0) throw new Error('Chosen+donor integrity FAILED!');

await fs.rename(outTmpPath, outPath);
const finalOut = await sha256Of(outPath);
const afterSource = await sha256Of(sourcePath);
console.log('\n=== FINAL ARTIFACTS ===');
console.log(`${outFileName}:`, { path: outPath, ...finalOut });
console.log('BASE1 AFTER:', afterSource);
if (beforeSource.sha256 !== afterSource.sha256) throw new Error('CRITICAL: BASE1 modified!');
console.log('BASE1 UNTOUCHED: OK');
