import fs from 'node:fs/promises';
import path from 'node:path';
import { readEaFile } from 'eafc-db-kit';

const squadPath = path.join(
  process.env.LOCALAPPDATA ?? '',
  'EA SPORTS FC 27',
  'settings',
  'Squads20261225005307987',
);

const file = await readEaFile(squadPath, { version: 'FC 27', kind: 'squad' });
const db = file.databases[0];
const tbl = (n) => db.tables.find((t) => t.name === n).records;

const players = tbl('players');
const teams = tbl('teams');
const leagues = tbl('leagues');
const ltl = tbl('leagueteamlinks');
const tpl = tbl('teamplayerlinks');
const formations = tbl('formations');
const dts = tbl('default_teamsheets');
const dm = tbl('default_mentalities');
const loans = tbl('playerloans');
const managers = tbl('manager');
const teamkits = tbl('teamkits');

const teamById = new Map(teams.map((t) => [Number(t.teamid), t]));
const leagueById = new Map(leagues.map((l) => [Number(l.leagueid), l]));
const playerById = new Map(players.map((p) => [Number(p.playerid), p]));
const teamLeague = new Map(ltl.map((r) => [Number(r.teamid), Number(r.leagueid)]));

// 1. Check L2226 male teams
console.log('=== L2226 MALE TEAMS ===');
for (const r of ltl.filter((x) => Number(x.leagueid) === 2226)) {
  const t = teamById.get(Number(r.teamid));
  if (Number(t?.gender) === 0) {
    console.log({ teamid: t.teamid, name: t.teamname, gender: t.gender });
  }
}

// 2. Check L76 ("Erkekler - Diğer" / Rest of World) teams
console.log('\n=== L76 (REST OF WORLD) TEAMS ===');
for (const r of ltl.filter((x) => Number(x.leagueid) === 76)) {
  const t = teamById.get(Number(r.teamid));
  console.log(`T${t.teamid}: ${t.teamname} (gender=${t.gender})`);
}

// 3. Check L382 (Free Agents) teams
console.log('\n=== L382 (FREE AGENTS) TEAMS ===');
for (const r of ltl.filter((x) => Number(x.leagueid) === 382)) {
  const t = teamById.get(Number(r.teamid));
  const cnt = tpl.filter((x) => Number(x.teamid) === Number(t.teamid)).length;
  console.log(`T${t.teamid}: ${t.teamname} (gender=${t.gender}, players=${cnt})`);
}

// 4. Check precomputed face stats on GK vs outfield
console.log('\n=== PRECOMPUTED FACE STATS CHECK ===');
const gkSample = players.find((p) => Number(p.gender) === 0 && Number(p.preferredposition1) === 0 && Number(p.overallrating) >= 86);
console.log('GK sample:', gkSample ? {
  playerid: gkSample.playerid, ovr: gkSample.overallrating,
  pacdiv: gkSample.pacdiv, shohan: gkSample.shohan, paskic: gkSample.paskic, driref: gkSample.driref, defspe: gkSample.defspe, phypos: gkSample.phypos,
  gkdiving: gkSample.gkdiving, gkhandling: gkSample.gkhandling, gkkicking: gkSample.gkkicking, gkreflexes: gkSample.gkreflexes, sprintspeed: gkSample.sprintspeed, gkpositioning: gkSample.gkpositioning,
} : null);
const stSample = playerById.get(231747);
console.log('Mbappe (231747):', stSample ? {
  playerid: stSample.playerid, ovr: stSample.overallrating,
  pacdiv: stSample.pacdiv, shohan: stSample.shohan, paskic: stSample.paskic, driref: stSample.driref, defspe: stSample.defspe, phypos: stSample.phypos,
  acceleration: stSample.acceleration, sprintspeed: stSample.sprintspeed,
} : null);
let missingFaceStats = 0;
for (const p of players) {
  if (p.pacdiv == null || p.shohan == null || p.paskic == null || p.driref == null || p.defspe == null || p.phypos == null) missingFaceStats++;
}
console.log('Players missing face stats:', missingFaceStats);

// 5. Check European leagues & player pool counts
// Top-tier European leagues + tier-2 European leagues
const euroTopLeagueIds = [1, 4, 10, 13, 16, 19, 31, 41, 50, 53, 56, 65, 66, 68, 80, 189, 308, 330];
const euroLowerLeagueIds = [14, 17, 20, 32, 54, 60, 61, 2076];
const euroAll = new Set([...euroTopLeagueIds, ...euroLowerLeagueIds]);
const MLS_ID = 39;
const SAUDI_ID = 350;

const eligibleClubIds = new Set();
const eligiblePlayerMap = new Map(); // playerid -> { p, teamid, leagueid }
const nonEuroStarCount = new Map();

for (const link of tpl) {
  const pid = Number(link.playerid);
  const tid = Number(link.teamid);
  const t = teamById.get(tid);
  const p = playerById.get(pid);
  if (!t || !p) continue;
  if (Number(t.gender) !== 0 || Number(p.gender) !== 0) continue;
  const lid = teamLeague.get(tid);
  if (lid === undefined) continue;
  const ovr = Number(p.overallrating);

  const isEuro = euroAll.has(lid);
  const isMlsOrSaudi = lid === MLS_ID || lid === SAUDI_ID;
  if (isEuro && ovr >= 75) {
    eligibleClubIds.add(tid);
    if (!eligiblePlayerMap.has(pid)) eligiblePlayerMap.set(pid, { p, tid, lid });
  } else if (isMlsOrSaudi && ovr >= 80) {
    eligibleClubIds.add(tid);
    if (!eligiblePlayerMap.has(pid)) eligiblePlayerMap.set(pid, { p, tid, lid });
  } else if (ovr >= 80 && lid !== 78 && lid !== 2255) {
    nonEuroStarCount.set(lid, (nonEuroStarCount.get(lid) ?? 0) + 1);
  }
}

const tiers = { '75-82': 0, '83-86': 0, '87-89': 0, '90+': 0 };
const posGroups = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
const posOf = (code) => {
  if (code === 0) return 'GK';
  if (code >= 1 && code <= 8) return 'DEF';
  if (code >= 9 && code <= 19) return 'MID';
  return 'FWD';
};
for (const { p } of eligiblePlayerMap.values()) {
  const ovr = Number(p.overallrating);
  if (ovr >= 90) tiers['90+']++;
  else if (ovr >= 87) tiers['87-89']++;
  else if (ovr >= 83) tiers['83-86']++;
  else tiers['75-82']++;
  posGroups[posOf(Number(p.preferredposition1))]++;
}
console.log('\n=== ELIGIBLE POOL (Euro all 75+ & MLS/Saudi 80+) ===');
console.log('Total unique players:', eligiblePlayerMap.size);
console.log('Tiers:', tiers);
console.log('PosGroups:', posGroups);
console.log('Non-Euro 80+ outside MLS/Saudi/National/Classic:', [...nonEuroStarCount.entries()].map(([lid, c]) => `L${lid}(${leagueById.get(lid)?.leaguename}): ${c}`));

// Also check euroTop only counts
let topOnly = 0;
let top90 = 0;
for (const { p, lid } of eligiblePlayerMap.values()) {
  if (euroTopLeagueIds.includes(lid) || lid === MLS_ID || lid === SAUDI_ID) {
    topOnly++;
    if (Number(p.overallrating) >= 90) top90++;
  }
}
console.log('Top-tier Euro + MLS/Saudi 80+:', topOnly, '| 90+:', top90);

// 6. Playable men's club counts (excluding national 78, FA 382, classic 2255, women 2136/2215-2226, dummy 111/383/2000/2028/2092/2240/2260-2263, MLS All Stars 111596)
const playableLeagues = leagues.filter((l) => {
  const lid = Number(l.leagueid);
  if (Number(l.iswomencompetition) !== 0) return false;
  if (Number(l.isinternationalleague) !== 0) return false;
  if ([78, 111, 382, 383, 2000, 2028, 2092, 2226, 2240, 2255, 2260, 2261, 2262, 2263].includes(lid)) return false;
  return true;
});
console.log('\n=== PLAYABLE MENS LEAGUES ===');
console.log(playableLeagues.map((l) => `L${l.leagueid}:${l.leaguename}(lvl=${l.level},c=${l.countryid})`).join('\n'));
const playableTeamCount = ltl.filter((r) => playableLeagues.some((l) => Number(l.leagueid) === Number(r.leagueid)) && Number(teamById.get(Number(r.teamid))?.gender) === 0 && Number(r.teamid) !== 111596).length;
console.log('Total playable mens clubs:', playableTeamCount);

// 7. Generic formations count (teamid === -1)
const genericFormations = formations.filter((f) => Number(f.teamid) === -1);
console.log('\n=== GENERIC FORMATIONS ===');
console.log('Count:', genericFormations.length);
console.log(genericFormations.map((f) => `F${f.formationid}:${f.formationname}`).join(', '));

// 8. Check default_teamsheets vs teamplayerlinks counts for Real Madrid (243) & Galatasaray (325)
for (const tid of [243, 325]) {
  const t = teamById.get(tid);
  const sheet = dts.find((r) => Number(r.teamid) === tid);
  const links = tpl.filter((r) => Number(r.teamid) === tid);
  const mgr = managers.find((m) => Number(m.teamid) === tid);
  const activeSlots = [];
  for (let i = 0; i < 52; i++) {
    if (Number(sheet[`playerid${i}`]) > 0) activeSlots.push(i);
  }
  const kits = teamkits.filter((k) => Number(k.teamid) === tid).slice(0, 2);
  console.log(`\n=== CLUB ${tid} (${t.teamname}) ===`);
  console.log('Links:', links.length, 'Active sheet slots:', activeSlots.length, `(0..${activeSlots[activeSlots.length - 1]})`, 'Empty gaps in 0..22:', [...Array(23).keys()].filter((i) => Number(sheet[`playerid${i}`]) <= 0));
  console.log('Manager:', mgr ? { managerid: mgr.managerid, name: `${mgr.firstname} ${mgr.surname}`, commonname: mgr.commonname, headassetid: mgr.headassetid } : null);
  console.log('Teamkit sample:', kits.map((k) => ({ kittype: k.teamkittypetech, col1: [k.teamcolorprimr, k.teamcolorprimg, k.teamcolorprimb], col2: [k.teamcolorsecr, k.teamcolorsecg, k.teamcolorsecb] })));
  console.log('Mentality count for club:', dm.filter((m) => Number(m.teamid) === tid).length);
}

// 9. Check loaned players sample and whether they appear in teamplayerlinks
console.log('\n=== LOANS SAMPLE ===');
for (const l of loans.slice(0, 3)) {
  const pLinks = tpl.filter((r) => Number(r.playerid) === Number(l.playerid)).map((r) => `${r.teamid}:${teamById.get(Number(r.teamid))?.teamname}`);
  console.log({ pid: l.playerid, from: l.teamidloanedfrom, links: pLinks });
}

// 10. Check teamid === 111592 squad sizes for donor club minimum check
const squadSizes = new Map();
for (const r of tpl) {
  const tid = Number(r.teamid);
  squadSizes.set(tid, (squadSizes.get(tid) ?? 0) + 1);
}
let minSize = 999;
let maxSize = 0;
for (const r of ltl) {
  const tid = Number(r.teamid);
  const lid = Number(r.leagueid);
  if (!euroAll.has(lid) && lid !== MLS_ID && lid !== SAUDI_ID) continue;
  const s = squadSizes.get(tid) ?? 0;
  if (s < minSize) minSize = s;
  if (s > maxSize) maxSize = s;
}
console.log(`\n=== ELIGIBLE CLUB SQUAD SIZES ===\nmin=${minSize}, max=${maxSize}`);

// 11. Test player portrait & club crest URLs on EA ratings page / drop-assets
console.log('\n=== TEST EA FC 27 PLAYER NAMES / RATINGS API & LOC ===');
const fc27InstallPaths = [
  'C:\\Program Files\\EA Games\\EA SPORTS FC 27',
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\EA SPORTS FC 27',
  'D:\\SteamLibrary\\steamapps\\common\\EA SPORTS FC 27',
  'D:\\EA Games\\EA SPORTS FC 27',
];
for (const p of fc27InstallPaths) {
  try {
    await fs.access(p);
    console.log('FC27 INSTALL FOUND:', p);
  } catch { /* ignore */ }
}

// Check EA Ratings public API endpoint
for (const url of [
  'https://drop-api.ea.com/rating/ea-sports-fc?locale=en&limit=3',
  'https://ratings-images-prod.pulse.ea.com/FC27/components/players/p231747.webp',
  'https://ratings-images-prod.pulse.ea.com/FC27/components/shields/243.webp',
  'https://ratings-images-prod.pulse.ea.com/FC27/components/teams/243.png',
  'https://ratings-images-prod.pulse.ea.com/FC27/components/crests/243.webp',
  'https://ratings-images-prod.pulse.ea.com/FC27/components/crests/243.png',
  'https://ratings-images-prod.pulse.ea.com/FC27/components/flags/18.webp',
  'https://ratings-images-prod.pulse.ea.com/FC27/components/leagues/53.webp',
]) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    const ct = res.headers.get('content-type');
    console.log(`${res.status} ${ct} -> ${url}`);
    if (res.ok && ct?.includes('json')) {
      const json = await res.json();
      console.log('JSON keys:', Object.keys(json));
      const item = json.items?.[0];
      if (item) {
        console.log('Sample item:', JSON.stringify({
          id: item.id,
          firstName: item.firstName,
          lastName: item.lastName,
          commonName: item.commonName,
          avatarUrl: item.avatarUrl,
          shieldUrl: item.shieldUrl,
          team: item.team,
          nationality: item.nationality,
          leagueName: item.leagueName,
        }, null, 2));
      }
    }
  } catch (err) {
    console.log(`ERR (${err.message}) -> ${url}`);
  }
}
