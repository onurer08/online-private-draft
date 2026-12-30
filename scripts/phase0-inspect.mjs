import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readEaFile } from 'eafc-db-kit';

const squadPath = path.join(
  process.env.LOCALAPPDATA ?? '',
  'EA SPORTS FC 27',
  'settings',
  'Squads20261225005307987',
);

const rawBytes = await fs.readFile(squadPath);
const baseSha256 = createHash('sha256').update(rawBytes).digest('hex');
console.log('=== SOURCE FILE ===');
console.log({ path: squadPath, byteLength: rawBytes.byteLength, sha256: baseSha256 });

// Raw header bytes 0..128
const headerSlice = rawBytes.subarray(0, 128);
const headerAscii = Array.from(headerSlice)
  .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
  .join('');
console.log('\n=== HEADER 0..128 ===');
console.log('ASCII:', headerAscii);
console.log('Magic (0..8):', rawBytes.subarray(0, 8).toString('latin1'));
console.log('Bytes 16..64 hex:', rawBytes.subarray(16, 64).toString('hex'));

// Read completely unfiltered
const t0 = Date.now();
const file = await readEaFile(squadPath, { version: 'FC 27', kind: 'squad' });
console.log(`\n=== PARSED IN ${Date.now() - t0}ms ===`);
console.log({
  container: file.container,
  inGameName: file.inGameName,
  metadataComplete: file.metadataComplete,
  warningsCount: file.warnings.length,
  warningsSample: file.warnings.slice(0, 5),
  databases: file.databases.map((d) => ({
    index: d.index,
    offset: d.offset,
    byteLength: d.byteLength,
    endianness: d.endianness,
    platform: d.platform,
    tableCount: d.tableCount,
    loadedTables: d.tables.length,
  })),
});

// Find the main roster database
const mainDb = file.databases.find((d) =>
  d.tables.some((t) => t.name === 'players') &&
  d.tables.some((t) => t.name === 'teams') &&
  d.tables.some((t) => t.name === 'teamplayerlinks'),
);
if (!mainDb) throw new Error('Main roster database not found!');

const getTable = (name) => mainDb.tables.find((t) => t.name === name);

console.log('\n=== ALL TABLES (mainDb index=' + mainDb.index + ') ===');
console.log(
  mainDb.tables
    .map((t) => `${t.name}(${t.records.length})`)
    .join(', '),
);

// Inspect key tables' columns
const keyTables = [
  'players',
  'teams',
  'leagues',
  'leagueteamlinks',
  'teamplayerlinks',
  'default_teamsheets',
  'teamsheets',
  'default_mentalities',
  'manager',
  'teammanagerlinks',
  'editedplayernames',
  'playerloans',
  'formations',
  'nations',
  'career_playercontract',
  'career_presignedcontract',
  'temp_teamplayerlinks',
  'teamplayerlinks_vh',
];
console.log('\n=== KEY TABLE SCHEMAS ===');
for (const name of keyTables) {
  const t = getTable(name);
  if (!t) {
    console.log(`- ${name}: [NOT PRESENT]`);
    continue;
  }
  console.log(`- ${name}: rows=${t.records.length}, cap=${t.capacity}, fields(${t.fields.length})=${t.fields.map((f) => f.name).join(', ')}`);
}

// Check nations/leagues/teams
const players = getTable('players').records;
const teams = getTable('teams').records;
const leagues = getTable('leagues').records;
const ltl = getTable('leagueteamlinks').records;
const tpl = getTable('teamplayerlinks').records;
const playerloans = getTable('playerloans')?.records ?? [];
const careerContracts = getTable('career_playercontract')?.records ?? [];
const preSigned = getTable('career_presignedcontract')?.records ?? [];

console.log('\n=== SAMPLE RECORDS ===');
console.log('players[0]:', JSON.stringify(players[0]));
console.log('teams[0]:', JSON.stringify(teams[0]));
console.log('teamplayerlinks[0]:', JSON.stringify(tpl[0]));
console.log('leagueteamlinks[0]:', JSON.stringify(ltl[0]));
if (getTable('default_teamsheets')?.records[0]) {
  console.log('default_teamsheets[0]:', JSON.stringify(getTable('default_teamsheets').records[0]));
}
if (getTable('manager')?.records[0]) {
  console.log('manager[0]:', JSON.stringify(getTable('manager').records[0]));
}
if (getTable('formations')?.records[0]) {
  console.log('formations[0]:', JSON.stringify(getTable('formations').records[0]));
}
if (playerloans[0]) {
  console.log('playerloans[0]:', JSON.stringify(playerloans[0]));
}
console.log('career_playercontract count:', careerContracts.length, 'presigned count:', preSigned.length);

// Check player/team gender columns
const teamById = new Map(teams.map((t) => [Number(t.teamid), t]));
const leagueById = new Map(leagues.map((l) => [Number(l.leagueid), l]));
const teamLeagueMap = new Map();
for (const row of ltl) {
  const tid = Number(row.teamid);
  const lid = Number(row.leagueid);
  if (!teamLeagueMap.has(tid)) teamLeagueMap.set(tid, []);
  teamLeagueMap.get(tid).push(lid);
}

console.log('\n=== FREE AGENTS & SPECIAL TEAMS CHECK ===');
const faCandidates = teams.filter((t) => /free|agent|rest|icon|hero|classic|all.?star|soccer.?aid|world/i.test(String(t.teamname ?? '')));
for (const t of faCandidates.slice(0, 40)) {
  const lids = teamLeagueMap.get(Number(t.teamid)) ?? [];
  const pCount = tpl.filter((r) => Number(r.teamid) === Number(t.teamid)).length;
  console.log(`teamid=${t.teamid} name="${t.teamname}" gender=${t.gender} leagues=[${lids.join(',')}] players=${pCount}`);
}

const fa111592 = teamById.get(111592);
console.log('teamid 111592:', fa111592 ? { name: fa111592.teamname, gender: fa111592.gender, leagues: teamLeagueMap.get(111592) } : 'NOT FOUND');
const faLinks = tpl.filter((r) => Number(r.teamid) === 111592);
const playerById = new Map(players.map((p) => [Number(p.playerid), p]));
const faGks = faLinks.filter((r) => {
  const p = playerById.get(Number(r.playerid));
  return p && Number(p.preferredposition1) === 0;
});
console.log(`111592 total players=${faLinks.length}, GKs=${faGks.length}`);

// Check gender distribution
const pGenders = new Map();
for (const p of players) {
  const g = p.gender;
  pGenders.set(g, (pGenders.get(g) ?? 0) + 1);
}
const tGenders = new Map();
for (const t of teams) {
  const g = t.gender;
  tGenders.set(g, (tGenders.get(g) ?? 0) + 1);
}
console.log('\n=== GENDER DISTRIBUTION ===');
console.log('players.gender:', Object.fromEntries(pGenders));
console.log('teams.gender:', Object.fromEntries(tGenders));

// Check all leagues with team counts and player counts
console.log('\n=== ALL LEAGUES ===');
const leagueRows = leagues.map((l) => {
  const lid = Number(l.leagueid);
  const tIds = ltl.filter((r) => Number(r.leagueid) === lid).map((r) => Number(r.teamid));
  const maleTeams = tIds.filter((tid) => Number(teamById.get(tid)?.gender ?? 0) === 0).length;
  const femaleTeams = tIds.filter((tid) => Number(teamById.get(tid)?.gender ?? 0) === 1).length;
  const sampleTeams = tIds.slice(0, 3).map((tid) => teamById.get(tid)?.teamname).filter(Boolean).join('/');
  return {
    leagueid: lid,
    name: l.leaguename,
    countryid: l.countryid,
    iswithintransferwindow: l.iswithintransferwindow,
    level: l.level,
    teams: tIds.length,
    maleTeams,
    femaleTeams,
    sampleTeams,
  };
}).sort((a, b) => a.leagueid - b.leagueid);

for (const lr of leagueRows) {
  console.log(
    `L${String(lr.leagueid).padEnd(5)} lvl=${lr.level} c=${String(lr.countryid).padEnd(4)} T=${String(lr.teams).padEnd(3)} (M:${lr.maleTeams}/F:${lr.femaleTeams}) | ${lr.name} | [${lr.sampleTeams}]`,
  );
}

// Check formations
const formations = getTable('formations')?.records ?? [];
console.log(`\n=== FORMATIONS (${formations.length}) ===`);
for (const f of formations.slice(0, 50)) {
  const posIds = [];
  for (let i = 0; i < 11; i++) posIds.push(f[`position${i}`]);
  console.log(`F${f.formationid} name="${f.formationname}" teamid=${f.teamid} pos=[${posIds.join(',')}]`);
}

// Check duplicate player links / loans
const playerClubCounts = new Map();
for (const r of tpl) {
  const pid = Number(r.playerid);
  playerClubCounts.set(pid, (playerClubCounts.get(pid) ?? 0) + 1);
}
let multiLinks = 0;
for (const c of playerClubCounts.values()) if (c > 1) multiLinks++;
console.log(`\n=== MULTI-TEAM LINKS ===\nPlayers with >1 teamplayerlinks row: ${multiLinks}`);
console.log('Total playerloans rows:', playerloans.length);

// Check preferredposition1 values
const posCounts = new Map();
for (const p of players) {
  if (Number(p.gender) === 0 && Number(p.overallrating) >= 75) {
    const pos = Number(p.preferredposition1);
    posCounts.set(pos, (posCounts.get(pos) ?? 0) + 1);
  }
}
console.log('\n=== MALE 75+ preferredposition1 COUNTS ===');
console.log(Object.fromEntries([...posCounts.entries()].sort((a, b) => a[0] - b[0])));

// Check famous players to verify names and IDs and test CDN
const playerNameLookup = getTable('editedplayernames')?.records ?? [];
const dcPlayerNames = getTable('dcplayernames')?.records ?? [];
console.log('\n=== NAME TABLES ===');
console.log('editedplayernames:', playerNameLookup.length, 'dcplayernames:', dcPlayerNames.length);
const findNames = ['playernames', 'dcplayernames', 'editedplayernames'];
for (const nt of mainDb.tables.filter((t) => /name/i.test(t.name))) {
  console.log(`name table: ${nt.name} (${nt.records.length}) fields=${nt.fields.slice(0, 8).map((f) => f.name).join(',')}`);
}

// Pick top 5 players by overallrating (male)
const topPlayers = players
  .filter((p) => Number(p.gender) === 0)
  .sort((a, b) => Number(b.overallrating) - Number(a.overallrating))
  .slice(0, 10)
  .map((p) => {
    const links = tpl.filter((r) => Number(r.playerid) === Number(p.playerid)).map((r) => {
      const t = teamById.get(Number(r.teamid));
      return `${r.teamid}:${t?.teamname ?? '?'}(L${(teamLeagueMap.get(Number(r.teamid)) ?? []).join('/')})`;
    });
    return {
      playerid: p.playerid,
      ovr: p.overallrating,
      pos1: p.preferredposition1,
      commonnameid: p.commonnameid,
      lastnameid: p.lastnameid,
      firstnameid: p.firstnameid,
      headclasscode: p.headclasscode,
      links,
    };
  });
console.log('\n=== TOP 10 MALE PLAYERS ===');
console.log(JSON.stringify(topPlayers, null, 2));

// Check teams table color fields and team types
const sampleClub = teams.find((t) => Number(t.teamid) === 243) || teams.find((t) => Number(t.teamid) === 1);
const superLigClubs = teams.filter((t) => (teamLeagueMap.get(Number(t.teamid)) ?? []).includes(68)).slice(0, 5);
console.log('\n=== SAMPLE CLUB (Real Madrid 243 or 1) ===');
console.log(JSON.stringify(sampleClub));
console.log('\n=== SUPER LIG (L68) SAMPLE ===');
console.log(superLigClubs.map((t) => ({ teamid: t.teamid, name: t.teamname, gender: t.gender, color1: t.teamcolor1r, color1g: t.teamcolor1g, color1b: t.teamcolor1b })));

// Check teamplayerlinks for a couple players to see columns
console.log('\n=== PLAYER 231747 (if present) ===');
const p231 = playerById.get(231747);
console.log('exists:', !!p231, p231 ? { ovr: p231.overallrating, gender: p231.gender, pos1: p231.preferredposition1 } : null);
console.log('links:', tpl.filter((r) => Number(r.playerid) === 231747).map((r) => ({ teamid: r.teamid, name: teamById.get(Number(r.teamid))?.teamname, jersey: r.jerseynumber, leagues: teamLeagueMap.get(Number(r.teamid)) })));

// Test live EA CDN URLs
const testPlayerIds = topPlayers.slice(0, 3).map((p) => Number(p.playerid));
const testClubIds = [243, 1, 325]; // Real Madrid, Arsenal, Galatasaray (verify from DB)
console.log('\n=== LIVE EA CDN TESTS ===');
const portraitPatterns = [
  (id) => `https://ratings-images-prod.pulse.ea.com/FC27/components/players/p${id}.webp`,
  (id) => `https://ratings-images-prod.pulse.ea.com/FC26/components/players/p${id}.webp`,
  (id) => `https://ratings-images-prod.pulse.ea.com/FC25/components/players/p${id}.webp`,
  (id) => `https://www.ea.com/ea-sports-fc/ultimate-team/web-app/content/27/spr/eFIGS/J-W/assets/images/portraits/item/p${id}.png`,
  (id) => `https://cdn.sofifa.net/players/${String(id).padStart(6, '0').slice(0, 3)}/${String(id).padStart(6, '0').slice(3)}/27_120.png`,
];
for (const pat of portraitPatterns) {
  const url = pat(testPlayerIds[0]);
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    console.log(`PORTRAIT ${res.status} ${res.headers.get('content-type')} -> ${url}`);
  } catch (err) {
    console.log(`PORTRAIT ERR (${err.message}) -> ${url}`);
  }
}
// Verify all 3 player IDs with FC27 pulse URL
for (const id of testPlayerIds) {
  const url = `https://ratings-images-prod.pulse.ea.com/FC27/components/players/p${id}.webp`;
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    console.log(`PORTRAIT_FC27 p${id}: ${res.status} ${res.headers.get('content-type')}`);
  } catch (err) {
    console.log(`PORTRAIT_FC27 p${id}: ERR ${err.message}`);
  }
}
// Test crest URLs
const crestPatterns = [
  (id) => `https://ratings-images-prod.pulse.ea.com/FC27/components/clubs/l${id}.webp`,
  (id) => `https://ratings-images-prod.pulse.ea.com/FC27/components/clubs/${id}.webp`,
  (id) => `https://ratings-images-prod.pulse.ea.com/FC27/components/teams/l${id}.webp`,
  (id) => `https://ratings-images-prod.pulse.ea.com/FC27/components/teams/${id}.webp`,
  (id) => `https://ratings-images-prod.pulse.ea.com/FC27/full/player-shields/en/27_${id}.webp`,
  (id) => `https://www.ea.com/ea-sports-fc/ultimate-team/web-app/content/27/spr/eFIGS/J-W/assets/images/crests/item/l${id}.png`,
  (id) => `https://eaassets-a.akamaihd.net/fifa/ultimate/web/images/crests/item/l${id}.png`,
  (id) => `https://cdn.sofifa.net/meta/team/${id}/120.png`,
];
for (const pat of crestPatterns) {
  const url = pat(testClubIds[0]);
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    console.log(`CREST ${res.status} ${res.headers.get('content-type')} -> ${url}`);
  } catch (err) {
    console.log(`CREST ERR (${err.message}) -> ${url}`);
  }
}
for (const id of testClubIds) {
  const t = teamById.get(id);
  console.log(`Test club ${id}: ${t?.teamname ?? 'NOT FOUND'}`);
}
