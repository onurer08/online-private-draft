import { z } from 'zod';

export const appLocaleSchema = z.enum(['en', 'tr']);
export const gameModeSchema = z.enum(['FRIENDLY_1V1', 'TOURNAMENT']);
export const playModeSchema = z.enum(['ONLINE', 'LOCAL_HOTSEAT', 'LOCAL_SOLO']);
export const funMultiplierSchema = z.enum(['NONE', 'GUARANTEED_90_PLUS', 'GOLD_80_PLUS']);
export const gamepadStyleSchema = z.enum(['PS', 'XBOX']);
export const positionGroupSchema = z.enum(['GK', 'DEF', 'MID', 'FWD']);
export const slotKindSchema = z.enum(['XI', 'BENCH', 'RESERVE']);
export const roomPhaseSchema = z.enum([
  'LOBBY',
  'TEAM_SELECT',
  'DRAFTING',
  'PES_TRADE',
  'EXPORTING',
  'SYNCING_SQUAD',
  'TOURNAMENT',
  'FINISHED',
]);
export const syncStatusSchema = z.enum([
  'PENDING',
  'TRANSFERRING',
  'SYNCED',
  'SKIPPED_REMOTE',
  'CONFLICT',
  'FAILED',
]);

export const opdErrorCodeSchema = z.enum([
  'SETTINGS_FOLDER_NOT_FOUND',
  'NO_BASE_SQUADS_FOUND',
  'UNSUPPORTED_DB_HEADER',
  'SCHEMA_ASSETS_MISSING',
  'OPD_SLOT_LIMIT_REACHED',
  'FILE_LOCKED',
  'DISK_FULL',
  'BASE_FILE_CHANGED',
  'WORKER_CRASHED',
  'POOL_EXHAUSTED',
  'ROOM_FULL',
  'ROOM_NOT_FOUND_OR_HOST_OFFLINE',
  'APP_VERSION_MISMATCH',
  'NAT_TIMEOUT',
  'CLUB_TAKEN',
  'DRAFT_ALREADY_STARTED',
  'INSUFFICIENT_PLAYERS',
  'SLOT_INVALID',
  'PLAYER_UNAVAILABLE',
  'PLAYER_LOCKED',
  'NOT_YOUR_TURN',
  'INVALID_STATE',
  'STALE_VERSION',
  'SHA256_MISMATCH',
  'INVALID_SCORE',
  'UNKNOWN',
]);

export const turnConfigSchema = z.object({
  urls: z.string().min(1),
  username: z.string(),
  credential: z.string(),
});

export const windowBoundsSchema = z.object({
  x: z.number().int().optional(),
  y: z.number().int().optional(),
  width: z.number().int().min(1024).max(7680),
  height: z.number().int().min(640).max(4320),
  isMaximized: z.boolean().optional(),
});

export const appSettingsSchema = z.object({
  schemaVersion: z.literal(1),
  locale: appLocaleSchema,
  muted: z.boolean(),
  gamepadStyle: gamepadStyleSchema,
  eaId: z.string().min(1).max(32),
  hasSetNickname: z.boolean().default(false),
  playerToken: z.string().uuid(),
  customSettingsDir: z.string().nullable(),
  customBaseSquadPath: z.string().nullable(),
  remoteOnlyMode: z.boolean(),
  turnConfig: turnConfigSchema.nullable(),
  windowBounds: windowBoundsSchema,
});

export const roomSettingsSchema = z.object({
  gameMode: gameModeSchema,
  enableThirdPlace: z.boolean(),
  liveDraftFeed: z.boolean(),
  enablePesTrade: z.boolean(),
  tradeLockCount: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  tradeRoundCount: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
  funMultiplier: funMultiplierSchema,
});

export const draftSlotSchema = z.object({
  slotIndex: z.number().int().min(0).max(22),
  kind: slotKindSchema,
  requiredPos: z.number().int().nullable(),
  requiredGroup: z.union([positionGroupSchema, z.literal('ANY')]),
  playerId: z.number().int().positive().nullable(),
});

export const draftRosterSchema = z.object({
  formationId: z.number().int().positive().nullable(),
  captainPlayerId: z.number().int().positive().nullable(),
  managerId: z.number().int().positive().nullable(),
  slots: z.array(draftSlotSchema),
  isReady: z.boolean(),
});

export const draftOfferSchema = z.object({
  offerId: z.string().min(1),
  kind: z.enum(['FORMATION', 'CAPTAIN', 'PLAYER', 'MANAGER']),
  slotIndex: z.number().int().min(0).max(22).nullable(),
  candidateIds: z.array(z.number().int().positive()),
  relaxedFrom: z.string().nullable(),
  createdAt: z.number(),
});

export const liveFeedEventSchema = z.object({
  id: z.string().min(1),
  timestamp: z.number(),
  participantId: z.string().min(1),
  participantName: z.string(),
  kind: z.enum(['OFFER', 'PICK', 'READY', 'TRADE', 'LOCK']),
  playerId: z.number().int().positive().optional(),
  targetPlayerId: z.number().int().positive().optional(),
  partnerName: z.string().optional(),
  text: z.string().optional(),
});

export const participantSchema = z.object({
  id: z.string().min(1),
  peerId: z.string().nullable(),
  name: z.string().min(1).max(32),
  isHost: z.boolean(),
  connected: z.boolean(),
  remoteOnly: z.boolean(),
  hasBaseSquad: z.boolean(),
  clubId: z.number().int().positive().nullable(),
  joinedOrder: z.number().int().min(0),
  roster: draftRosterSchema,
  pickedCount: z.number().int().min(0).max(23),
  syncStatus: syncStatusSchema,
  syncProgress: z.number().min(0).max(100),
  activeOffer: draftOfferSchema.nullable(),
});

export const tradeSelectionStepSchema = z.enum(['TARGET', 'PROTECT', 'UNWANTED']);

export const tradeStepDraftSchema = z.object({
  targetParticipantId: z.string().min(1).optional(),
  targetPlayerId: z.number().int().positive().optional(),
  protectedPlayerId: z.number().int().positive().optional(),
  unwantedPlayerId: z.number().int().positive().optional(),
});

export const tradeSubmissionSchema = z.object({
  protectedPlayerIds: z.array(z.number().int().positive()),
  targetParticipantId: z.string().min(1),
  targetPlayerId: z.number().int().positive(),
  unwantedPlayerId: z.number().int().positive(),
});

export const tradeResolutionItemSchema = z.object({
  stealerId: z.string(),
  victimId: z.string(),
  targetPlayerId: z.number().int().positive(),
  protectedByVictimIds: z.array(z.number().int().positive()),
  status: z.enum(['STOLEN', 'BLOCKED']),
  sentBackPlayerId: z.number().int().positive().nullable(),
  swapMode: z.enum(['MUTUAL', 'UNWANTED', 'NONE']),
});

export const tradeStateSchema = z.object({
  subPhase: z.enum(['SELECTING', 'REVEAL_TARGETS', 'REVEAL_RESULTS', 'DONE']),
  selectionStep: tradeSelectionStepSchema.default('TARGET'),
  stepSubmittedParticipantIds: z.array(z.string()).default([]),
  currentRound: z.number().int().min(1),
  totalRounds: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  lockCount: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  submittedParticipantIds: z.array(z.string()),
  revealedTargets: z.array(
    z.object({
      participantId: z.string(),
      targetParticipantId: z.string(),
      targetPlayerId: z.number().int().positive(),
    }),
  ),
  revealedResults: z.array(tradeResolutionItemSchema),
  completedTrades: z.array(
    z.object({
      round: z.number().int().min(1),
      fromParticipantId: z.string(),
      toParticipantId: z.string(),
      givenPlayerId: z.number().int().positive(),
      takenPlayerId: z.number().int().positive(),
    }),
  ),
});

export const bracketMatchSchema = z.object({
  id: z.string().min(1),
  round: z.enum(['QF', 'SF', 'THIRD_PLACE', 'FINAL', 'FRIENDLY']),
  slot: z.number().int().min(0),
  participantAId: z.string().nullable(),
  participantBId: z.string().nullable(),
  scoreA: z.number().int().min(0).nullable(),
  scoreB: z.number().int().min(0).nullable(),
  penA: z.number().int().min(0).nullable(),
  penB: z.number().int().min(0).nullable(),
  winnerId: z.string().nullable(),
  loserId: z.string().nullable(),
  status: z.enum(['WAITING', 'LOCKED_FOR_THIRD_PLACE', 'READY', 'DONE', 'BYE']),
  nextWinMatchId: z.string().nullable(),
  nextWinSide: z.enum(['A', 'B']).nullable(),
  nextLoseMatchId: z.string().nullable(),
  nextLoseSide: z.enum(['A', 'B']).nullable(),
});

export const tournamentStateSchema = z.object({
  gameMode: gameModeSchema,
  enableThirdPlace: z.boolean(),
  matches: z.array(bracketMatchSchema),
  championId: z.string().nullable(),
  runnerUpId: z.string().nullable(),
  thirdPlaceId: z.string().nullable(),
});

export const squadSyncMetaSchema = z.object({
  fileName: z.string().min(1),
  displayName: z.string().min(1),
  byteLength: z.number().int().positive(),
  sha256: z.string().length(64),
  exportedAt: z.string(),
});

export const roomStateSchema = z.object({
  sessionId: z.string().min(1),
  roomCode: z.string().min(1),
  playMode: playModeSchema,
  phase: roomPhaseSchema,
  stateVersion: z.number().int().min(0),
  hostParticipantId: z.string().min(1),
  settings: roomSettingsSchema,
  baseFileSha256: z.string().nullable(),
  baseFileName: z.string().nullable(),
  participants: z.array(participantSchema),
  liveFeed: z.array(liveFeedEventSchema),
  trade: tradeStateSchema.nullable(),
  syncMeta: squadSyncMetaSchema.nullable(),
  tournament: tournamentStateSchema.nullable(),
  exportedFileName: z.string().nullable(),
  seed: z.number().int(),
  updatedAt: z.number(),
});

export const opdFileRecordSchema = z.object({
  fileName: z.string().min(1),
  displayName: z.string().min(1),
  directory: z.string().min(1),
  byteLength: z.number().int().nonnegative(),
  sha256: z.string().length(64),
  createdAt: z.string(),
  sessionId: z.string().nullable(),
});

export const opdFilesRegistrySchema = z.object({
  schemaVersion: z.literal(1),
  files: z.array(opdFileRecordSchema),
});

export const historyPlayerSnapshotSchema = z.object({
  playerId: z.number().int().positive(),
  name: z.string(),
  shortName: z.string(),
  overall: z.number().int(),
  primaryPos: z.number().int(),
  portraitUrl: z.string(),
  slotKind: slotKindSchema,
});

export const historyEntrySchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  playMode: playModeSchema,
  gameMode: gameModeSchema,
  roomCode: z.string(),
  squadFileName: z.string().nullable(),
  participants: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      clubId: z.number().int(),
      clubName: z.string(),
      formationName: z.string(),
      managerName: z.string().nullable(),
      avgOverall: z.number(),
      captainPlayerId: z.number().int().positive().nullable().optional(),
      playerIds: z.array(z.number().int().positive()),
      players: z.array(historyPlayerSnapshotSchema).optional(),
    }),
  ),
  tournament: tournamentStateSchema,
});

export const historyFileSchema = z.object({
  schemaVersion: z.literal(1),
  entries: z.array(historyEntrySchema),
});

export const exportRequestSchema = z.object({
  baseFilePath: z.string().min(1),
  expectedBaseSha256: z.string().length(64),
  outputDir: z.string().min(1),
  fileName: z.string().min(1),
  displayName: z.string().min(1).max(32),
  teams: z
    .array(
      z.object({
        participantId: z.string().min(1),
        clubId: z.number().int().positive(),
        formationId: z.number().int().positive(),
        captainPlayerId: z.number().int().positive(),
        managerId: z.number().int().positive().nullable(),
        squadPlayerIds: z.array(z.number().int().positive()).length(23),
      }),
    )
    .min(1)
    .max(8),
});

export const scoreInputSchema = z.object({
  matchId: z.string().min(1),
  scoreA: z.number().int().min(0).max(99),
  scoreB: z.number().int().min(0).max(99),
  penA: z.number().int().min(0).max(99).nullable(),
  penB: z.number().int().min(0).max(99).nullable(),
});

/** P2P control protocol messages (validated with Zod on every receive) */
export const p2pMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('HOST_HELLO'),
    hostPeerId: z.string(),
    hostParticipantId: z.string(),
    roomCode: z.string(),
    stateVersion: z.number().int(),
    protocolVersion: z.number().int(),
    appVersion: z.string(),
  }),
  z.object({
    type: z.literal('CLIENT_HELLO'),
    playerToken: z.string().uuid(),
    name: z.string().min(1).max(32),
    remoteOnly: z.boolean(),
    hasBaseSquad: z.boolean(),
    baseFileSha256: z.string().nullable().optional(),
    protocolVersion: z.number().int(),
    appVersion: z.string(),
  }),
  z.object({
    type: z.literal('ACTION_REJECTED'),
    code: opdErrorCodeSchema,
    message: z.string(),
    stateVersion: z.number().int(),
    details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  }),
  z.object({
    type: z.literal('STATE_SNAPSHOT'),
    state: roomStateSchema,
  }),
  z.object({
    type: z.literal('UPDATE_SETTINGS'),
    settings: roomSettingsSchema,
  }),
  z.object({
    type: z.literal('SELECT_CLUB'),
    clubId: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('REQUEST_OFFER'),
    kind: z.enum(['FORMATION', 'CAPTAIN', 'PLAYER', 'MANAGER']),
    slotIndex: z.number().int().min(0).max(22).nullable(),
  }),
  z.object({
    type: z.literal('OFFER_READY'),
    offer: draftOfferSchema,
  }),
  z.object({
    type: z.literal('PICK_CARD'),
    offerId: z.string(),
    candidateId: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('SWAP_SLOTS'),
    slotA: z.number().int().min(0).max(22),
    slotB: z.number().int().min(0).max(22),
  }),
  z.object({
    type: z.literal('SET_CAPTAIN'),
    playerId: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('SET_READY'),
    ready: z.boolean(),
  }),
  z.object({
    type: z.literal('SUBMIT_BLIND_TRADE'),
    submission: tradeSubmissionSchema,
  }),
  z.object({
    type: z.literal('SUBMIT_TRADE_STEP'),
    step: tradeSelectionStepSchema,
    targetParticipantId: z.string().min(1).optional(),
    playerId: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('ADVANCE_TRADE_REVEAL'),
  }),
  z.object({
    type: z.literal('SQUAD_META'),
    meta: squadSyncMetaSchema,
  }),
  z.object({
    type: z.literal('SQUAD_STATUS'),
    status: syncStatusSchema,
    progress: z.number().min(0).max(100),
  }),
  z.object({
    type: z.literal('HOST_HANDOVER_SNAPSHOT'),
    handoverId: z.string(),
    state: roomStateSchema,
    permanentPickedIds: z.array(z.number().int().positive()),
    reservedByParticipant: z.record(z.string(), z.array(z.number().int().positive())),
    pendingTradeSubmissions: z.record(z.string(), tradeSubmissionSchema).optional(),
    pendingTradeDrafts: z.record(z.string(), tradeStepDraftSchema).optional(),
  }),
  z.object({
    type: z.literal('HOST_HANDOVER_ACK'),
    handoverId: z.string(),
    accepted: z.boolean(),
  }),
  z.object({
    type: z.literal('HOST_TRANSFERRED'),
    newHostPeerId: z.string(),
    newHostParticipantId: z.string(),
    stateVersion: z.number().int(),
  }),
  z.object({
    type: z.literal('HISTORY_RECORD'),
    entry: historyEntrySchema,
  }),
]);

export type P2PMessage = z.infer<typeof p2pMessageSchema>;
