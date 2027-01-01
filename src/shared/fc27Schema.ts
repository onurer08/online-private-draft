/**
 * EA SPORTS FC 27 verified binary schema & domain ID mappings.
 *
 * Verified directly against real local FC 27 squad file:
 *   Squads20261225005307987 (10,844,447 bytes, FBCHUNKS container, 82 tables,
 *   database index 0, little-endian PC, eafc-db-kit@1.1.0, 0 warnings).
 */

export const FC27_CONTAINER = {
  /** Expected container format reported by eafc-db-kit */
  container: 'ea-save' as const,
  /** Magic header bytes at offset 0..8 */
  magic: 'FBCHUNKS',
  /** Display name offset (null-terminated Latin-1 string, up to byte 81; [82..98] is GUID) */
  inGameNameOffset: 18,
  inGameNameMaxChars: 63,
  /**
   * FC 27 FBCHUNKS save integrity rules (verified against Squads20261225005307987,
   * SquadOnline20261218203727863, and Alexy-Lin/FC27-Squads-Editor):
   * - MUST pass `saveIntegrity: 'preserve'` to eafc-db-kit because its default
   *   'invalidate' zeroes legacy offsets [118, 32], [218, 16], and [1142, 16],
   *   which corrupts FC 27 header flags and the GUID prefix at 1150..1170.
   * - Bytes [82..98] hold the 16-byte EA Save Schema GUID across all FC 27 saves,
   *   so `inGameName` MUST stay inside [18..82).
   * - When converting a `SaveType_Online\0` base (`SquadOnline*`) into a native
   *   `SaveType_Squads\0` `Squads_OPD_XX` file: rewrite the 16-byte marker at
   *   1126..1142 to `SaveType_Squads\0`, append the 45,985-byte empty `BNRY` `cds`
   *   chunk when no tail exists, update PayloadSize at offset 1174 (`db.offset - 4`)
   *   to `totalLength - db.offset`, and normalize `version.isonline = 0`.
   * - Zero ONLY the 8 stale hash bytes immediately following the SaveType marker
   *   (1142..1150) and update uint32 LE DataSize at offset 14 to `totalLength - 1126`.
   */
  saveIntegrityMode: 'preserve' as const,
  saveTypeMarker: 'SaveType_Squads\0',
  onlineSaveTypeMarker: 'SaveType_Online\0',
  staleHashByteLength: 8,
  dataSizeOffset: 14,
  dataSizeDiff: 1126,
  /** Default Windows squad settings folder relative to %LocalAppData% */
  defaultRelativeSettingsPath: ['EA SPORTS FC 27', 'settings'] as const,
  /** Timestamped native save naming pattern fallback if Squads_OPD_XX isn't listed in-game */
  nativeSquadFileRegex: /^Squads\d{17}$/,
  /** Primary OPD naming pattern tested in Phase 0 Test A1 */
  opdSquadFileRegex: /^Squads_OPD_\d{2}$/,
  /** Preferred in-game display name prefix */
  opdDisplayNamePrefix: 'OPD_',
  /** Main roster DB expected index (always resolved dynamically by required table names) */
  defaultDatabaseIndex: 0,
  /** Maximum squad size enforced by EA FC 27 / eafc-db-kit default_teamsheets */
  maxTeamSquadSize: 52,
} as const;

export const FC27_TABLES = {
  players: 'players',
  teams: 'teams',
  leagues: 'leagues',
  leagueTeamLinks: 'leagueteamlinks',
  teamPlayerLinks: 'teamplayerlinks',
  teamPlayerLinksVh: 'teamplayerlinks_vh',
  defaultTeamSheets: 'default_teamsheets',
  defaultMentalities: 'default_mentalities',
  formations: 'formations',
  managers: 'manager',
  playerLoans: 'playerloans',
  editedPlayerNames: 'editedplayernames',
  dcPlayerNames: 'dcplayernames',
  teamKits: 'teamkits',
  version: 'version',
} as const;

/**
 * NOTE: Verified in FC 27 Squads20261225005307987:
 * - `teamsheets`, `teammanagerlinks`, `nations`, `temp_teamplayerlinks`,
 *   `career_playercontract`, and `career_presignedcontract` are NOT present.
 * - `manager` table directly links each club via `manager.teamid`.
 * - `players` table stores numeric name IDs (`firstnameid`, `lastnameid`, `commonnameid`).
 *   Player names are resolved via EA public ratings API (cached in userData) or
 *   optional editedplayernames/dcplayernames overrides.
 */

export const FC27_SPECIAL_IDS = {
  /** Primary Free Agents ("Serbest") club inside League 382 (241 players, 31 GKs verified) */
  freeAgentsTeamId: 111592,
  /** Secondary Free Agents pool in League 382 (150 players) */
  secondaryFreeAgentsTeamId: 131368,
  /** Free Agent Managers placeholder team in League 382 */
  freeAgentManagersTeamId: 131680,
  /** Special MLS All Stars team sitting inside League 76 (Rest of World) */
  mlsAllStarsTeamId: 111596,
  /** Generic formation sentinel (`formations.teamid === -1`) */
  genericFormationTeamId: -1,
  /** Empty slot sentinel in `default_teamsheets.playeridXX` and team roles */
  emptyPlayerSlot: -1,
  /** Reserve position code used by eafc-db-kit when moving player links */
  reservePositionCode: 29,
  /** Gender field integer codes on both `players.gender` and `teams.gender` */
  genderMale: 0,
  genderFemale: 1,
} as const;

export const FC27_LEAGUE_IDS = {
  // Top-tier European men's leagues (75+ eligible)
  denmarkSuperliga: 1,
  belgiumProLeague: 4,
  netherlandsEredivisie: 10,
  englandPremierLeague: 13,
  franceLigue1: 16,
  germanyBundesliga: 19,
  italySerieA: 31,
  norwayEliteserien: 41,
  scotlandPremiership: 50,
  spainLaLiga: 53,
  swedenAllsvenskan: 56,
  irelandPremierDivision: 65,
  polandEkstraklasa: 66,
  turkeySuperLig: 68,
  austriaBundesliga: 80,
  switzerlandSuperLeague: 189,
  portugalLigaPortugal: 308,
  romaniaSuperLiga: 330,

  // Lower-tier European men's leagues (controlled via single flag in constants)
  englandChampionship: 14,
  franceLigue2: 17,
  germanyBundesliga2: 20,
  italySerieB: 32,
  spainLaLiga2: 54,
  englandLeagueOne: 60,
  englandLeagueTwo: 61,
  germany3Liga: 2076,

  // Special 80+ star leagues per OPD rules
  mls: 39,
  saudiProLeague: 350,

  // Rest of World (contains both European clubs & non-Euro/special teams)
  restOfWorldMen: 76,

  // Strictly excluded leagues
  menNationalTeams: 78,
  freeAgentsLeague: 382,
  classicXiLeague: 2255,
  womenNationalTeams: 2136,
  womenBundesliga: 2215,
  womenWsl: 2216,
  womenArkemaPl: 2218,
  womenNwsl: 2221,
  womenLigaF: 2222,
  womenRestOfWorld: 2226,
} as const;

export const EUROPEAN_TOP_LEAGUE_IDS: readonly number[] = [
  FC27_LEAGUE_IDS.denmarkSuperliga,
  FC27_LEAGUE_IDS.belgiumProLeague,
  FC27_LEAGUE_IDS.netherlandsEredivisie,
  FC27_LEAGUE_IDS.englandPremierLeague,
  FC27_LEAGUE_IDS.franceLigue1,
  FC27_LEAGUE_IDS.germanyBundesliga,
  FC27_LEAGUE_IDS.italySerieA,
  FC27_LEAGUE_IDS.norwayEliteserien,
  FC27_LEAGUE_IDS.scotlandPremiership,
  FC27_LEAGUE_IDS.spainLaLiga,
  FC27_LEAGUE_IDS.swedenAllsvenskan,
  FC27_LEAGUE_IDS.irelandPremierDivision,
  FC27_LEAGUE_IDS.polandEkstraklasa,
  FC27_LEAGUE_IDS.turkeySuperLig,
  FC27_LEAGUE_IDS.austriaBundesliga,
  FC27_LEAGUE_IDS.switzerlandSuperLeague,
  FC27_LEAGUE_IDS.portugalLigaPortugal,
  FC27_LEAGUE_IDS.romaniaSuperLiga,
];

export const EUROPEAN_LOWER_LEAGUE_IDS: readonly number[] = [
  FC27_LEAGUE_IDS.englandChampionship,
  FC27_LEAGUE_IDS.franceLigue2,
  FC27_LEAGUE_IDS.germanyBundesliga2,
  FC27_LEAGUE_IDS.italySerieB,
  FC27_LEAGUE_IDS.spainLaLiga2,
  FC27_LEAGUE_IDS.englandLeagueOne,
  FC27_LEAGUE_IDS.englandLeagueTwo,
  FC27_LEAGUE_IDS.germany3Liga,
];

/** Leagues that are never shown in Team Select and never drawn into draft pools */
export const EXCLUDED_LEAGUE_IDS: ReadonlySet<number> = new Set([
  FC27_LEAGUE_IDS.menNationalTeams,
  111, // Internal home/away placeholder league
  FC27_LEAGUE_IDS.freeAgentsLeague,
  383, // Internal player-club placeholder
  2000,
  2028, // Placeholder world league
  2092, // Futsal placeholder
  FC27_LEAGUE_IDS.womenNationalTeams,
  FC27_LEAGUE_IDS.womenBundesliga,
  FC27_LEAGUE_IDS.womenWsl,
  FC27_LEAGUE_IDS.womenArkemaPl,
  FC27_LEAGUE_IDS.womenNwsl,
  FC27_LEAGUE_IDS.womenLigaF,
  FC27_LEAGUE_IDS.womenRestOfWorld, // Contains 2 dummy male *TeamName* rows
  2240, // Nike/5v5 special event teams
  FC27_LEAGUE_IDS.classicXiLeague, // Classic XI, Soccer Aid, Club XIs
  2260,
  2261,
  2262,
  2263,
]);

/** Explicitly excluded team IDs even if inside a playable league */
export const EXCLUDED_TEAM_IDS: ReadonlySet<number> = new Set([
  FC27_SPECIAL_IDS.freeAgentsTeamId,
  FC27_SPECIAL_IDS.secondaryFreeAgentsTeamId,
  FC27_SPECIAL_IDS.freeAgentManagersTeamId,
  FC27_SPECIAL_IDS.mlsAllStarsTeamId,
  132727, // Marketing Team 1 (dummy placeholder)
  132728, // Marketing Team 2 (dummy placeholder)
]);

/**
 * Verified European clubs residing inside Rest of World (League 76)
 * so European 75+ pools can optionally include them while excluding
 * Bahia, Atl. Nacional, Al Ain, Buriram, MLS All Stars, and placeholders.
 */
export const EUROPEAN_REST_OF_WORLD_TEAM_IDS: ReadonlySet<number> = new Set([
  211, // Dinamo Zagreb
  263, // Hajduk Split
  264, // Omonia FC
  266, // Slavia Praha
  267, // Sparta Praha
  278, // AEK Athens
  280, // Olympiacos FC
  393, // PAOK FC
  1874, // Ferencvárosi TC
  1884, // Panathinaikos
  100135, // APOEL FC
  100325, // HJK Helsinki
  101047, // Dynamo Kyiv
  101059, // Shakhtar Donetsk
  110468, // Viktoria Plzeň
  112372, // PFC Ludogorets
  113888, // Qarabağ FK
]);

export const FC27_POSITION_CODES = {
  GK: 0,
  SW: 1,
  RWB: 2,
  RB: 3,
  RCB: 4,
  CB: 5,
  LCB: 6,
  LB: 7,
  LWB: 8,
  RDM: 9,
  CDM: 10,
  LDM: 11,
  RM: 12,
  RCM: 13,
  CM: 14,
  LCM: 15,
  LM: 16,
  RAM: 17,
  CAM: 18,
  LAM: 19,
  RF: 20,
  CF: 21,
  LF: 22,
  RW: 23,
  RS: 24,
  ST: 25,
  LS: 26,
  LW: 27,
  SUB: 28,
  RES: 29,
} as const;

export const FC27_PLAYER_COLUMNS = {
  id: 'playerid',
  overall: 'overallrating',
  gender: 'gender',
  nationality: 'nationality',
  birthdate: 'birthdate',
  firstNameId: 'firstnameid',
  lastNameId: 'lastnameid',
  commonNameId: 'commonnameid',
  preferredPositions: [
    'preferredposition1',
    'preferredposition2',
    'preferredposition3',
    'preferredposition4',
    'preferredposition5',
    'preferredposition6',
    'preferredposition7',
  ] as const,
  /** Pre-computed card face stats (present & non-null for all 21,623 rows verified) */
  faceStats: {
    pacDiv: 'pacdiv',
    shoHan: 'shohan',
    pasKic: 'paskic',
    driRef: 'driref',
    defSpe: 'defspe',
    phyPos: 'phypos',
  } as const,
  /** Underlying outfield attributes used as fallback formula if face stats are missing */
  outfieldStats: {
    acceleration: 'acceleration',
    sprintSpeed: 'sprintspeed',
    positioning: 'positioning',
    finishing: 'finishing',
    shotPower: 'shotpower',
    longShots: 'longshots',
    volleys: 'volleys',
    penalties: 'penalties',
    vision: 'vision',
    crossing: 'crossing',
    freeKickAccuracy: 'freekickaccuracy',
    shortPassing: 'shortpassing',
    longPassing: 'longpassing',
    curve: 'curve',
    agility: 'agility',
    balance: 'balance',
    reactions: 'reactions',
    ballControl: 'ballcontrol',
    dribbling: 'dribbling',
    composure: 'composure',
    interceptions: 'interceptions',
    headingAccuracy: 'headingaccuracy',
    defensiveAwareness: 'defensiveawareness',
    standingTackle: 'standingtackle',
    slidingTackle: 'slidingtackle',
    jumping: 'jumping',
    stamina: 'stamina',
    strength: 'strength',
    aggression: 'aggression',
  } as const,
  /** Underlying goalkeeper attributes */
  gkStats: {
    diving: 'gkdiving',
    handling: 'gkhandling',
    kicking: 'gkkicking',
    reflexes: 'gkreflexes',
    speed: 'sprintspeed',
    positioning: 'gkpositioning',
  } as const,
} as const;

export const FC27_TEAM_COLUMNS = {
  id: 'teamid',
  name: 'teamname',
  gender: 'gender',
  overall: 'overallrating',
  attack: 'attackrating',
  midfield: 'midfieldrating',
  defense: 'defenserating',
  colors: {
    c1: ['teamcolor1r', 'teamcolor1g', 'teamcolor1b'] as const,
    c2: ['teamcolor2r', 'teamcolor2g', 'teamcolor2b'] as const,
    c3: ['teamcolor3r', 'teamcolor3g', 'teamcolor3b'] as const,
  },
  roles: [
    'captainid',
    'penaltytakerid',
    'freekicktakerid',
    'leftfreekicktakerid',
    'rightfreekicktakerid',
    'longkicktakerid',
    'leftcornerkicktakerid',
    'rightcornerkicktakerid',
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
  ] as const,
} as const;

export const FC27_TEAMSHEET_ROLES = [
  'captainid',
  'penaltytakerid',
  'freekicktakerid',
  'leftfreekicktakerid',
  'rightfreekicktakerid',
  'longkicktakerid',
  'leftcornerkicktakerid',
  'rightcornerkicktakerid',
] as const;

export const FC27_GENERIC_FORMATION_IDS: readonly number[] = [
  1, // 4-1-3-2
  2, // 4-1-4-1
  3, // 4-2-3-1 Narrow
  4, // 4-2-3-1 Wide
  5, // 4-2-4
  6, // 4-3-1-2
  7, // 4-3-2-1
  8, // 4-3-3 Flat
  9, // 4-3-3 Holding
  10, // 4-3-3 Defend
  11, // 4-3-3 Attack
  13, // 4-2-2-2
  14, // 4-1-2-1-2 Wide
  15, // 4-1-2-1-2 Narrow
  16, // 4-4-2 Flat
  17, // 4-4-2 Holding
  18, // 4-4-1-1
  20, // 4-5-1 Flat
  21, // 4-5-1 Attack
  22, // 3-1-4-2
  23, // 3-4-1-2
  24, // 3-4-2-1
  25, // 3-4-3
  27, // 3-5-2
  29, // 5-2-1-2
  30, // 5-2-3
  31, // 5-3-2
  33, // 5-4-1
  36, // 4-2-1-3
];

/**
 * Verified live EA CDN & public Ratings API URLs (tested Phase 0, 2026-12-30).
 * - FC27 player portraits: HTTP 200 image/webp for p231747, p190042, p237067, p1397.
 * - Club crests / flags: pulse.ea.com direct ID paths returned 403; drop-assets URLs
 *   are returned dynamically per team/nation by `drop-api.ea.com/rating/ea-sports-fc`.
 */
export const FC27_ASSETS = {
  playerPortraitUrl: (playerId: number): string =>
    `https://ratings-images-prod.pulse.ea.com/FC27/components/players/p${playerId}.webp`,
  clubCrestFallbackUrl: (teamId: number): string =>
    `https://cdn.easysbc.io/fc27/clubs/${teamId}.png`,
  clubCrestSecondaryFallbackUrl: (teamId: number): string =>
    `https://cdn.futwiz.com/assets/img/fc27/badges/${teamId}.png`,
  ratingsApiBaseUrl: 'https://drop-api.ea.com/rating/ea-sports-fc',
  allowedHosts: [
    'ratings-images-prod.pulse.ea.com',
    'drop-assets.ea.com',
    'drop-api.ea.com',
    'cdn.easysbc.io',
    'cdn.futwiz.com',
  ] as const,
} as const;
