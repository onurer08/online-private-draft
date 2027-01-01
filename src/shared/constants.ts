import type { FormationDef, FunMultiplier, PositionGroup, RoomSettings } from './types';

export const APP_NAME = 'Online Private Draft';
export const APP_SHORT = 'OPD';
export const APP_VERSION = '1.0.1';
export const PROTOCOL_VERSION = 4;
export const CATALOG_SCHEMA_VERSION = 3;

/** GitHub repository used for release update checks and XML schema updates */
export const GITHUB_REPO_OWNER = 'onurer08';
export const GITHUB_REPO_NAME = 'online-private-draft';
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_SCHEMA_MANIFEST_URL = `https://raw.githubusercontent.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/main/schemas/manifest.json`;

export const MAX_PLAYERS = 8;
export const MIN_ONLINE_PLAYERS = 2;
export const SQUAD_SIZE = 23;
export const STARTING_XI_SIZE = 11;
export const BENCH_SIZE = 7;
export const RESERVE_SIZE = 5;
export const OFFER_SIZE = 5;
export const DEFAULT_TRADE_LOCK_COUNT = 1 as const;
export const DEFAULT_TRADE_ROUND_COUNT = 1 as const;

/** Include EFL Championship/L1/L2, Ligue 2, Bundesliga 2/3. Liga, Serie B, LaLiga 2 in Europe 75+ pool */
export const INCLUDE_LOWER_EURO_LEAGUES = true;

export const DRAFT_MIN_OVR_EUROPE = 75;
export const DRAFT_MIN_OVR_STARS_LEAGUES = 80; // MLS & Saudi Pro League
export const CAPTAIN_MIN_OVR = 88;
export const CAPTAIN_FALLBACK_THRESHOLDS = [88, 85, 80, 75] as const;

/**
 * Two-stage tier-first draw probabilities (sum = 100):
 * - 75–79 (low): rare (12%)
 * - 80–85 (normal): core pool (79%)
 * - 86–99 (high): rare (9%), internally split 86–88 (80%) vs 89+ (20%)
 */
export const DRAFT_TIER_WEIGHTS = {
  low: { min: 75, max: 79, weight: 12 },
  normal: { min: 80, max: 85, weight: 79 },
  high: { min: 86, max: 99, weight: 9 },
  highUpperSplitMin: 89,
  highUpperSplitProb: 0.2,
} as const;

export const BENCH_SLOT_GROUPS: readonly PositionGroup[] = [
  'GK',
  'DEF',
  'DEF',
  'MID',
  'MID',
  'FWD',
  'FWD',
];

export const RESERVE_SLOT_GROUPS: readonly (PositionGroup | 'ANY')[] = [
  'DEF',
  'MID',
  'FWD',
  'ANY',
  'ANY',
];

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  gameMode: 'FRIENDLY_1V1',
  enableThirdPlace: true,
  liveDraftFeed: true,
  enablePesTrade: false,
  tradeLockCount: DEFAULT_TRADE_LOCK_COUNT,
  tradeRoundCount: DEFAULT_TRADE_ROUND_COUNT,
  funMultiplier: 'NONE' satisfies FunMultiplier,
};

/** Readable room code alphabet excluding ambiguous 0, O, 1, I */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_PREFIX = 'OPD-';

export const TRYSTERO_APP_ID = 'online-private-draft-v1';

/** Public Nostr signaling relays for serverless trystero@0.27.0 */
export const TRYSTERO_RELAYS: readonly string[] = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.nostr.band',
  'wss://relay.snort.social',
];

export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export const NETWORK_TIMEOUTS = {
  hostHelloMs: 8000,
  natWarningMs: 10000,
  squadTransferMs: 30000,
  squadMaxRetries: 3,
  updaterFetchMs: 5000,
  assetFetchMs: 8000,
  ratingsFetchMs: 10000,
} as const;

export const MIN_DONOR_SQUAD_SIZE = 18;
export const MIN_DONOR_GK_COUNT = 1;
export const MAX_ASSET_LRU_ENTRIES = 120;

export const POSITION_LABELS: Readonly<Record<number, string>> = {
  0: 'GK',
  1: 'SW',
  2: 'RWB',
  3: 'RB',
  4: 'RCB',
  5: 'CB',
  6: 'LCB',
  7: 'LB',
  8: 'LWB',
  9: 'RDM',
  10: 'CDM',
  11: 'LDM',
  12: 'RM',
  13: 'RCM',
  14: 'CM',
  15: 'LCM',
  16: 'LM',
  17: 'RAM',
  18: 'CAM',
  19: 'LAM',
  20: 'RF',
  21: 'CF',
  22: 'LF',
  23: 'RW',
  24: 'RS',
  25: 'ST',
  26: 'LS',
  27: 'LW',
  28: 'SUB',
  29: 'RES',
};

/** Equivalent/neighboring position codes for fallback matching before relaxing group */
export const POSITION_FAMILY: Readonly<Record<number, readonly number[]>> = {
  0: [0],
  1: [5, 4, 6],
  2: [3, 12],
  3: [2, 7, 5, 12],
  4: [5, 6, 3, 7],
  5: [4, 6, 3, 7, 10],
  6: [5, 4, 7, 3],
  7: [8, 3, 5, 16],
  8: [7, 16],
  9: [10, 11, 14, 13],
  10: [9, 11, 14, 13, 15, 5],
  11: [10, 9, 14, 15],
  12: [23, 17, 16, 14, 3],
  13: [14, 15, 10, 18],
  14: [13, 15, 10, 18, 12, 16],
  15: [14, 13, 10, 18],
  16: [27, 19, 12, 14, 7],
  17: [18, 19, 23, 12],
  18: [17, 19, 14, 21, 25],
  19: [18, 17, 27, 16],
  20: [21, 23, 25],
  21: [25, 24, 26, 18],
  22: [21, 27, 25],
  23: [12, 27, 17, 25],
  24: [25, 26, 21],
  25: [24, 26, 21, 23, 27, 18],
  26: [25, 24, 21],
  27: [16, 23, 19, 25],
};

/** 29 verified generic FC 27 formations extracted directly from Squads20261230174447482 */
export const FORMATIONS_CATALOG: readonly FormationDef[] = [
  { id: 1, name: '4-1-3-2', label: '4-1-3-2', defenders: 4.5, midfielders: 3.5, attackers: 2, positions: [0,3,4,6,7,10,12,14,16,24,26], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.5,0.33],[0.9,0.56],[0.5,0.52],[0.1,0.56],[0.6,0.85],[0.4,0.85]] },
  { id: 2, name: '4-1-4-1', label: '4-1-4-1', defenders: 4.5, midfielders: 4.5, attackers: 1, positions: [0,3,4,6,7,10,12,13,15,16,25], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.5,0.33],[0.9,0.6],[0.65,0.5],[0.35,0.5],[0.1,0.6],[0.5,0.85]] },
  { id: 3, name: '4-2-3-1', label: '4-2-3-1 Narrow', defenders: 5, midfielders: 4, attackers: 1, positions: [0,3,4,6,7,9,11,17,18,19,25], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.35],[0.35,0.35],[0.85,0.67],[0.5,0.67],[0.15,0.67],[0.5,0.87]] },
  { id: 4, name: '4-2-3-1', label: '4-2-3-1 Wide', defenders: 5, midfielders: 4, attackers: 1, positions: [0,3,4,6,7,9,11,12,16,18,25], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.35],[0.35,0.35],[0.9,0.6],[0.1,0.6],[0.5,0.67],[0.5,0.87]] },
  { id: 5, name: '4-2-4', label: '4-2-4', defenders: 4, midfielders: 2, attackers: 4, positions: [0,3,4,6,7,13,15,23,24,26,27], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.5],[0.35,0.5],[0.9,0.8],[0.6,0.85],[0.4,0.85],[0.1,0.8]] },
  { id: 6, name: '4-3-1-2', label: '4-3-1-2', defenders: 4, midfielders: 3.5, attackers: 2.5, positions: [0,3,4,6,7,13,14,15,18,24,26], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.5],[0.5,0.48],[0.35,0.5],[0.5,0.7],[0.6,0.85],[0.4,0.85]] },
  { id: 7, name: '4-3-2-1', label: '4-3-2-1', defenders: 4, midfielders: 3.5, attackers: 2.5, positions: [0,3,4,6,7,13,14,15,17,19,25], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.5],[0.5,0.48],[0.35,0.5],[0.75,0.7],[0.25,0.7],[0.5,0.85]] },
  { id: 8, name: '4-3-3', label: '4-3-3 Flat', defenders: 4, midfielders: 3, attackers: 3, positions: [0,3,4,6,7,13,14,15,23,25,27], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.5],[0.5,0.48],[0.35,0.5],[0.9,0.8],[0.5,0.85],[0.1,0.8]] },
  { id: 9, name: '4-3-3', label: '4-3-3 Holding', defenders: 4, midfielders: 3, attackers: 3, positions: [0,3,4,6,7,10,13,15,23,25,27], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.5,0.33],[0.65,0.5],[0.35,0.5],[0.9,0.8],[0.5,0.85],[0.1,0.8]] },
  { id: 10, name: '4-3-3', label: '4-3-3 Defend', defenders: 4, midfielders: 3, attackers: 3, positions: [0,3,4,6,7,9,11,14,23,25,27], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.35],[0.35,0.35],[0.5,0.5],[0.9,0.8],[0.5,0.85],[0.1,0.8]] },
  { id: 11, name: '4-3-3', label: '4-3-3 Attack', defenders: 4, midfielders: 3, attackers: 3, positions: [0,3,4,6,7,13,15,18,23,25,27], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.5],[0.35,0.5],[0.5,0.67],[0.9,0.8],[0.5,0.87],[0.1,0.8]] },
  { id: 13, name: '4-2-2-2', label: '4-2-2-2', defenders: 5, midfielders: 3, attackers: 2, positions: [0,3,4,6,7,9,11,17,19,24,26], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.35],[0.35,0.35],[0.75,0.67],[0.25,0.67],[0.6,0.87],[0.4,0.87]] },
  { id: 14, name: '4-1-2-1-2', label: '4-1-2-1-2 Wide', defenders: 4, midfielders: 3.5, attackers: 2.5, positions: [0,3,4,6,7,10,12,16,18,24,26], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.5,0.33],[0.9,0.56],[0.1,0.56],[0.5,0.67],[0.6,0.87],[0.4,0.87]] },
  { id: 15, name: '4-1-2-1-2', label: '4-1-2-1-2 Narrow', defenders: 4, midfielders: 3.5, attackers: 2.5, positions: [0,3,4,6,7,10,13,15,18,24,26], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.5,0.33],[0.65,0.5],[0.35,0.5],[0.5,0.67],[0.6,0.87],[0.4,0.87]] },
  { id: 16, name: '4-4-2', label: '4-4-2 Flat', defenders: 4, midfielders: 4, attackers: 2, positions: [0,3,4,6,7,12,13,15,16,24,26], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.9,0.6],[0.65,0.5],[0.35,0.5],[0.1,0.6],[0.6,0.85],[0.4,0.85]] },
  { id: 17, name: '4-4-2', label: '4-4-2 Holding', defenders: 4, midfielders: 4, attackers: 2, positions: [0,3,4,6,7,9,11,12,16,24,26], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.35],[0.35,0.35],[0.9,0.56],[0.1,0.56],[0.6,0.85],[0.4,0.85]] },
  { id: 18, name: '4-4-1-1', label: '4-4-1-1', defenders: 4, midfielders: 4.5, attackers: 1.5, positions: [0,3,4,6,7,12,13,15,16,18,25], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.9,0.56],[0.65,0.5],[0.35,0.5],[0.1,0.56],[0.5,0.67],[0.5,0.87]] },
  { id: 20, name: '4-5-1', label: '4-5-1 Flat', defenders: 4, midfielders: 5, attackers: 1, positions: [0,3,4,6,7,12,13,14,15,16,25], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.9,0.56],[0.65,0.5],[0.5,0.48],[0.35,0.5],[0.1,0.56],[0.5,0.85]] },
  { id: 21, name: '4-5-1', label: '4-5-1 Attack', defenders: 4, midfielders: 5, attackers: 1, positions: [0,3,4,6,7,12,14,16,17,19,25], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.9,0.53],[0.5,0.48],[0.1,0.53],[0.75,0.67],[0.25,0.67],[0.5,0.87]] },
  { id: 22, name: '3-1-4-2', label: '3-1-4-2', defenders: 3.5, midfielders: 4.5, attackers: 2, positions: [0,4,5,6,10,12,13,15,16,24,26], coords: [[0.5,0.02],[0.7,0.15],[0.5,0.175],[0.3,0.15],[0.5,0.35],[0.9,0.56],[0.65,0.5],[0.35,0.5],[0.1,0.56],[0.6,0.85],[0.4,0.85]] },
  { id: 23, name: '3-4-1-2', label: '3-4-1-2', defenders: 3, midfielders: 4.5, attackers: 2.5, positions: [0,4,5,6,12,13,15,16,18,24,26], coords: [[0.5,0.02],[0.7,0.15],[0.5,0.175],[0.3,0.15],[0.9,0.56],[0.65,0.5],[0.35,0.5],[0.1,0.56],[0.5,0.67],[0.6,0.87],[0.4,0.87]] },
  { id: 24, name: '3-4-2-1', label: '3-4-2-1', defenders: 3, midfielders: 5, attackers: 2, positions: [0,4,5,6,12,13,15,16,17,19,25], coords: [[0.5,0.02],[0.7,0.15],[0.5,0.175],[0.3,0.15],[0.9,0.56],[0.65,0.5],[0.35,0.5],[0.1,0.56],[0.75,0.7],[0.25,0.7],[0.5,0.87]] },
  { id: 25, name: '3-4-3', label: '3-4-3', defenders: 3, midfielders: 4, attackers: 3, positions: [0,4,5,6,12,13,15,16,23,25,27], coords: [[0.5,0.02],[0.7,0.15],[0.5,0.175],[0.3,0.15],[0.9,0.56],[0.65,0.5],[0.35,0.5],[0.1,0.56],[0.9,0.8],[0.5,0.85],[0.1,0.8]] },
  { id: 27, name: '3-5-2', label: '3-5-2', defenders: 3, midfielders: 5, attackers: 2, positions: [0,4,5,6,9,11,12,16,18,24,26], coords: [[0.5,0.02],[0.7,0.15],[0.5,0.175],[0.3,0.15],[0.65,0.35],[0.35,0.35],[0.9,0.56],[0.1,0.56],[0.5,0.62],[0.6,0.87],[0.4,0.87]] },
  { id: 29, name: '5-2-1-2', label: '5-2-1-2', defenders: 6, midfielders: 2, attackers: 2, positions: [0,3,4,5,6,7,13,15,18,24,26], coords: [[0.5,0.02],[0.9,0.22],[0.7,0.15],[0.5,0.175],[0.3,0.15],[0.1,0.22],[0.65,0.5],[0.35,0.5],[0.5,0.67],[0.6,0.87],[0.4,0.87]] },
  { id: 30, name: '5-2-3', label: '5-2-3', defenders: 6, midfielders: 3, attackers: 1, positions: [0,3,4,5,6,7,13,15,23,25,27], coords: [[0.5,0.02],[0.9,0.22],[0.7,0.15],[0.5,0.175],[0.3,0.15],[0.1,0.22],[0.65,0.5],[0.35,0.5],[0.9,0.8],[0.5,0.85],[0.1,0.8]] },
  { id: 31, name: '5-3-2', label: '5-3-2', defenders: 5, midfielders: 3, attackers: 2, positions: [0,3,4,5,6,7,10,13,15,24,26], coords: [[0.5,0.02],[0.9,0.22],[0.7,0.15],[0.5,0.175],[0.3,0.15],[0.1,0.22],[0.5,0.33],[0.65,0.5],[0.35,0.5],[0.6,0.85],[0.4,0.85]] },
  { id: 33, name: '5-4-1', label: '5-4-1', defenders: 5, midfielders: 4, attackers: 1, positions: [0,3,4,5,6,7,12,13,15,16,25], coords: [[0.5,0.02],[0.9,0.22],[0.7,0.15],[0.5,0.175],[0.3,0.15],[0.1,0.22],[0.9,0.6],[0.65,0.5],[0.35,0.5],[0.1,0.6],[0.5,0.85]] },
  { id: 36, name: '4-2-1-3', label: '4-2-1-3', defenders: 4, midfielders: 3, attackers: 3, positions: [0,3,4,6,7,9,11,18,23,25,27], coords: [[0.5,0.02],[0.9,0.22],[0.65,0.15],[0.35,0.15],[0.1,0.22],[0.65,0.35],[0.35,0.35],[0.5,0.67],[0.9,0.8],[0.5,0.87],[0.1,0.8]] },
];

export function positionGroupOf(posCode: number): PositionGroup {
  if (posCode === 0) return 'GK';
  if (posCode >= 1 && posCode <= 8) return 'DEF';
  if (posCode >= 9 && posCode <= 19) return 'MID';
  return 'FWD';
}

export function getFormationById(formationId: number | null): FormationDef | undefined {
  if (formationId === null) return undefined;
  return FORMATIONS_CATALOG.find((f) => f.id === formationId);
}
