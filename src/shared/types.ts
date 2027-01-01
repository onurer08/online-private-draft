export type AppLocale = 'en' | 'tr';

export type GameMode = 'FRIENDLY_1V1' | 'TOURNAMENT';

export type PlayMode = 'ONLINE' | 'LOCAL_HOTSEAT' | 'LOCAL_SOLO';

export type FunMultiplier = 'NONE' | 'GUARANTEED_90_PLUS' | 'GOLD_80_PLUS';

export type GamepadButtonStyle = 'PS' | 'XBOX';

export type PositionGroup = 'GK' | 'DEF' | 'MID' | 'FWD';

export type SlotKind = 'XI' | 'BENCH' | 'RESERVE';

export type RoomPhase =
  | 'LOBBY'
  | 'TEAM_SELECT'
  | 'DRAFTING'
  | 'PES_TRADE'
  | 'EXPORTING'
  | 'SYNCING_SQUAD'
  | 'TOURNAMENT'
  | 'FINISHED';

export type P2PConnectionStage =
  | 'IDLE'
  | 'CONNECTING_RELAY'
  | 'WAITING_PEERS'
  | 'ESTABLISHING_WEBRTC'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'HOST_DISCONNECTED'
  | 'ERROR';

export type SyncStatus =
  | 'PENDING'
  | 'TRANSFERRING'
  | 'SYNCED'
  | 'SKIPPED_REMOTE'
  | 'CONFLICT'
  | 'FAILED';

export type OpdErrorCode =
  | 'SETTINGS_FOLDER_NOT_FOUND'
  | 'NO_BASE_SQUADS_FOUND'
  | 'UNSUPPORTED_DB_HEADER'
  | 'SCHEMA_ASSETS_MISSING'
  | 'OPD_SLOT_LIMIT_REACHED'
  | 'FILE_LOCKED'
  | 'DISK_FULL'
  | 'BASE_FILE_CHANGED'
  | 'WORKER_CRASHED'
  | 'POOL_EXHAUSTED'
  | 'ROOM_FULL'
  | 'ROOM_NOT_FOUND_OR_HOST_OFFLINE'
  | 'APP_VERSION_MISMATCH'
  | 'NAT_TIMEOUT'
  | 'CLUB_TAKEN'
  | 'DRAFT_ALREADY_STARTED'
  | 'INSUFFICIENT_PLAYERS'
  | 'SLOT_INVALID'
  | 'PLAYER_UNAVAILABLE'
  | 'PLAYER_LOCKED'
  | 'NOT_YOUR_TURN'
  | 'INVALID_STATE'
  | 'STALE_VERSION'
  | 'SHA256_MISMATCH'
  | 'INVALID_SCORE'
  | 'UNKNOWN';

export interface OpdError {
  readonly code: OpdErrorCode;
  readonly message: string;
  readonly details?: Record<string, string | number | boolean | null>;
}

export interface FaceStats {
  readonly pac: number;
  readonly sho: number;
  readonly pas: number;
  readonly dri: number;
  readonly def: number;
  readonly phy: number;
  readonly isGk: boolean;
}

export interface RgbTuple {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface LeagueEntry {
  readonly leagueId: number;
  readonly name: string;
  readonly countryId: number;
  readonly isEuropeanTop: boolean;
  readonly isEuropeanLower: boolean;
  readonly isMls: boolean;
  readonly isSaudi: boolean;
}

export interface ClubEntry {
  readonly teamId: number;
  readonly name: string;
  readonly leagueId: number;
  readonly overall: number;
  readonly attack: number;
  readonly midfield: number;
  readonly defense: number;
  readonly color1: RgbTuple;
  readonly color2: RgbTuple;
  readonly color3: RgbTuple;
  readonly crestUrl: string | null;
}

export interface PlayerCatalogEntry {
  readonly playerId: number;
  readonly name: string;
  readonly shortName: string;
  readonly fromTeamId: number;
  readonly leagueId: number;
  readonly nationalityId: number;
  readonly overall: number;
  readonly primaryPos: number;
  readonly altPositions: readonly number[];
  readonly jerseyNumber: number;
  readonly age: number;
  readonly stats: FaceStats;
  readonly portraitUrl: string;
  readonly flagUrl: string | null;
}

export interface ManagerEntry {
  readonly managerId: number;
  readonly name: string;
  readonly teamId: number;
  readonly nationalityId: number;
  readonly starRating: number;
}

export interface FormationDef {
  readonly id: number;
  readonly name: string;
  readonly label: string;
  readonly defenders: number;
  readonly midfielders: number;
  readonly attackers: number;
  readonly positions: readonly number[];
  readonly coords: readonly (readonly [number, number])[];
}

export interface CatalogPayload {
  readonly schemaVersion: number;
  readonly baseFileName: string;
  readonly baseFilePath: string;
  readonly baseFileSha256: string;
  readonly baseFileByteLength: number;
  readonly extractedAt: string;
  readonly players: readonly PlayerCatalogEntry[];
  readonly clubs: readonly ClubEntry[];
  readonly leagues: readonly LeagueEntry[];
  readonly managers: readonly ManagerEntry[];
}

export interface TurnConfig {
  readonly urls: string;
  readonly username: string;
  readonly credential: string;
}

export interface WindowBounds {
  readonly x?: number;
  readonly y?: number;
  readonly width: number;
  readonly height: number;
  readonly isMaximized?: boolean;
}

export interface AppSettings {
  readonly schemaVersion: 1;
  readonly locale: AppLocale;
  readonly muted: boolean;
  readonly gamepadStyle: GamepadButtonStyle;
  readonly eaId: string;
  readonly hasSetNickname: boolean;
  readonly playerToken: string;
  readonly customSettingsDir: string | null;
  readonly customBaseSquadPath: string | null;
  readonly remoteOnlyMode: boolean;
  readonly turnConfig: TurnConfig | null;
  readonly windowBounds: WindowBounds;
}

export interface RoomSettings {
  readonly gameMode: GameMode;
  readonly enableThirdPlace: boolean;
  readonly liveDraftFeed: boolean;
  readonly enablePesTrade: boolean;
  readonly tradeLockCount: 1 | 2 | 3;
  readonly tradeRoundCount: 1 | 2 | 3;
  readonly funMultiplier: FunMultiplier;
}

export interface DraftSlotAssignment {
  readonly slotIndex: number; // 0..10 XI, 11..17 BENCH, 18..22 RESERVE
  readonly kind: SlotKind;
  readonly requiredPos: number | null; // specific pos code for XI, null for flexible bench/res
  readonly requiredGroup: PositionGroup | 'ANY';
  readonly playerId: number | null;
}

export interface DraftRoster {
  readonly formationId: number | null;
  readonly captainPlayerId: number | null;
  readonly managerId: number | null;
  readonly slots: readonly DraftSlotAssignment[];
  readonly isReady: boolean;
}

export interface DraftOffer {
  readonly offerId: string;
  readonly kind: 'FORMATION' | 'CAPTAIN' | 'PLAYER' | 'MANAGER';
  readonly slotIndex: number | null;
  readonly candidateIds: readonly number[];
  readonly relaxedFrom: string | null;
  readonly createdAt: number;
}

export interface LiveFeedEvent {
  readonly id: string;
  readonly timestamp: number;
  readonly participantId: string;
  readonly participantName: string;
  readonly kind: 'OFFER' | 'PICK' | 'READY' | 'TRADE' | 'LOCK';
  readonly playerId?: number;
  readonly targetPlayerId?: number;
  readonly partnerName?: string;
  readonly text?: string;
}

export interface Participant {
  readonly id: string; // stable playerToken in online mode or synthetic id in hotseat
  readonly peerId: string | null;
  readonly name: string;
  readonly isHost: boolean;
  readonly connected: boolean;
  readonly remoteOnly: boolean;
  readonly hasBaseSquad: boolean;
  readonly clubId: number | null;
  readonly joinedOrder: number;
  readonly roster: DraftRoster;
  readonly pickedCount: number;
  readonly syncStatus: SyncStatus;
  readonly syncProgress: number; // 0..100
  readonly activeOffer: DraftOffer | null;
}

export type TradeSelectionStep = 'TARGET' | 'PROTECT' | 'UNWANTED';

export interface TradeStepDraft {
  readonly targetParticipantId?: string;
  readonly targetPlayerId?: number;
  readonly protectedPlayerId?: number;
  readonly unwantedPlayerId?: number;
}

export interface TradeSubmission {
  readonly protectedPlayerIds: readonly number[];
  readonly targetParticipantId: string;
  readonly targetPlayerId: number;
  readonly unwantedPlayerId: number;
}

export interface TradeResolutionItem {
  readonly stealerId: string;
  readonly victimId: string;
  readonly targetPlayerId: number;
  readonly protectedByVictimIds: readonly number[];
  readonly status: 'STOLEN' | 'BLOCKED';
  readonly sentBackPlayerId: number | null;
  readonly swapMode: 'MUTUAL' | 'UNWANTED' | 'NONE';
}

export interface TradeState {
  readonly subPhase: 'SELECTING' | 'REVEAL_TARGETS' | 'REVEAL_RESULTS' | 'DONE';
  readonly selectionStep: TradeSelectionStep;
  readonly stepSubmittedParticipantIds: readonly string[];
  readonly currentRound: number;
  readonly totalRounds: 1 | 2 | 3;
  readonly lockCount: 1 | 2 | 3;
  readonly submittedParticipantIds: readonly string[];
  readonly revealedTargets: readonly {
    readonly participantId: string;
    readonly targetParticipantId: string;
    readonly targetPlayerId: number;
  }[];
  readonly revealedResults: readonly TradeResolutionItem[];
  readonly completedTrades: readonly {
    readonly round: number;
    readonly fromParticipantId: string;
    readonly toParticipantId: string;
    readonly givenPlayerId: number;
    readonly takenPlayerId: number;
  }[];
}

export type BracketMatchStatus = 'WAITING' | 'LOCKED_FOR_THIRD_PLACE' | 'READY' | 'DONE' | 'BYE';

export type BracketRound = 'QF' | 'SF' | 'THIRD_PLACE' | 'FINAL' | 'FRIENDLY';

export interface BracketMatch {
  readonly id: string;
  readonly round: BracketRound;
  readonly slot: number;
  readonly participantAId: string | null;
  readonly participantBId: string | null;
  readonly scoreA: number | null;
  readonly scoreB: number | null;
  readonly penA: number | null;
  readonly penB: number | null;
  readonly winnerId: string | null;
  readonly loserId: string | null;
  readonly status: BracketMatchStatus;
  readonly nextWinMatchId: string | null;
  readonly nextWinSide: 'A' | 'B' | null;
  readonly nextLoseMatchId: string | null;
  readonly nextLoseSide: 'A' | 'B' | null;
}

export interface TournamentState {
  readonly gameMode: GameMode;
  readonly enableThirdPlace: boolean;
  readonly matches: readonly BracketMatch[];
  readonly championId: string | null;
  readonly runnerUpId: string | null;
  readonly thirdPlaceId: string | null;
}

export interface SquadSyncMeta {
  readonly fileName: string;
  readonly displayName: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly exportedAt: string;
}

export interface RoomState {
  readonly sessionId: string;
  readonly roomCode: string;
  readonly playMode: PlayMode;
  readonly phase: RoomPhase;
  readonly stateVersion: number;
  readonly hostParticipantId: string;
  readonly settings: RoomSettings;
  readonly baseFileSha256: string | null;
  readonly baseFileName: string | null;
  readonly participants: readonly Participant[];
  readonly liveFeed: readonly LiveFeedEvent[];
  readonly trade: TradeState | null;
  readonly syncMeta: SquadSyncMeta | null;
  readonly tournament: TournamentState | null;
  readonly exportedFileName: string | null;
  readonly seed: number;
  readonly updatedAt: number;
}

export interface ExportTeamInput {
  readonly participantId: string;
  readonly clubId: number;
  readonly formationId: number;
  readonly captainPlayerId: number;
  readonly managerId: number | null;
  readonly squadPlayerIds: readonly number[]; // exact 23: 0..10 XI, 11..17 bench, 18..22 res
}

export interface ExportRequest {
  readonly baseFilePath: string;
  readonly expectedBaseSha256: string;
  readonly outputDir: string;
  readonly fileName: string;
  readonly displayName: string;
  readonly teams: readonly ExportTeamInput[];
}

export interface ExportResult {
  readonly fileName: string;
  readonly filePath: string;
  readonly displayName: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly donorTopUps: number;
  readonly sanitizedRoles: number;
}

export interface OpdFileRecord {
  readonly fileName: string;
  readonly displayName: string;
  readonly directory: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly createdAt: string;
  readonly sessionId: string | null;
}

export interface CleanableFileInfo {
  readonly fileName: string;
  readonly byteLength: number;
  readonly modifiedAt: string;
  readonly isActiveSession: boolean;
  readonly registered: boolean;
}

export interface CleanResultItem {
  readonly fileName: string;
  readonly deleted: boolean;
  readonly errorCode?: OpdErrorCode;
  readonly message?: string;
}

export interface HistoryPlayerSnapshot {
  readonly playerId: number;
  readonly name: string;
  readonly shortName: string;
  readonly overall: number;
  readonly primaryPos: number;
  readonly portraitUrl: string;
  readonly slotKind: SlotKind;
}

export interface HistoryParticipantSnapshot {
  readonly id: string;
  readonly name: string;
  readonly clubId: number;
  readonly clubName: string;
  readonly formationName: string;
  readonly managerName: string | null;
  readonly avgOverall: number;
  readonly captainPlayerId?: number | null;
  readonly playerIds: readonly number[];
  readonly players?: readonly HistoryPlayerSnapshot[];
}

export interface HistoryEntry {
  readonly id: string;
  readonly createdAt: string;
  readonly playMode: PlayMode;
  readonly gameMode: GameMode;
  readonly roomCode: string;
  readonly squadFileName: string | null;
  readonly participants: readonly HistoryParticipantSnapshot[];
  readonly tournament: TournamentState;
}

export interface HistoryFile {
  readonly schemaVersion: 1;
  readonly entries: readonly HistoryEntry[];
}

export interface HeadToHeadRecord {
  readonly opponentId: string;
  readonly opponentName: string;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  readonly goalsFor: number;
  readonly goalsAgainst: number;
}

export interface SquadPathStatus {
  readonly found: boolean;
  readonly settingsDir: string | null;
  readonly baseFilePath: string | null;
  readonly baseFileName: string | null;
  readonly baseFileMtimeMs?: number;
  readonly errorCode?: OpdErrorCode;
}

export interface UpdateCheckResult {
  readonly hasUpdate: boolean;
  readonly currentVersion: string;
  readonly latestVersion?: string;
  readonly releaseUrl?: string;
}

export interface SchemaUpdateResult {
  readonly updated: boolean;
  readonly version?: string;
  readonly errorCode?: OpdErrorCode;
  readonly message?: string;
}

export interface ClearFc27CacheResult {
  readonly ok: boolean;
  readonly reason?: 'GAME_RUNNING' | 'DIR_NOT_FOUND' | 'FAILED';
  readonly removedFiles: number;
  readonly freedBytes: number;
  readonly message?: string;
}
