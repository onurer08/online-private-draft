import {
  APP_VERSION,
  DEFAULT_ROOM_SETTINGS,
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_PREFIX,
  SQUAD_SIZE,
  getFormationById,
} from '../../shared/constants';
import {
  DraftPoolManager,
  applyFormationToRoster,
  computeTeamAverageOverall,
  createEmptyRoster,
  findBestSlotForCaptain,
  swapRosterSlots,
} from '../../shared/draftEngine';
import {
  editMatchScore,
  generateBracket,
  isTournamentFinished,
  submitMatchScore,
} from '../../shared/bracketEngine';
import {
  buildRevealedTargets,
  createBlindTradeState,
  resolveBlindTradeRound,
  validateTradeStep,
  validateTradeSubmission,
} from '../../shared/tradeEngine';
import type { P2PMessage } from '../../shared/schemas';
import type {
  AppSettings,
  CatalogPayload,
  ClubEntry,
  DraftOffer,
  ExportTeamInput,
  HistoryEntry,
  HistoryPlayerSnapshot,
  OpdError,
  OpdErrorCode,
  P2PConnectionStage,
  Participant,
  PlayMode,
  PlayerCatalogEntry,
  RoomSettings,
  RoomState,
  SyncStatus,
  TradeSelectionStep,
  TradeStepDraft,
  TradeSubmission,
  TurnConfig,
} from '../../shared/types';
import { P2PRoomClient, sha256Hex } from './p2pRoom';

export interface ControllerCallbacks {
  onStateChange: (state: RoomState | null) => void;
  onStageChange: (stage: P2PConnectionStage) => void;
  onError: (error: OpdError) => void;
  onNatWarning: () => void;
  onHandoverRequest: (req: { handoverId: string; fromHostName: string }) => void;
  onHistoryRecord: (entry: HistoryEntry) => void;
  onAutosave: (state: RoomState) => void;
  onSquadConflict: (info: { fileName: string; displayName: string; sha256: string; bytes: Uint8Array }) => void;
  onCatalogRefreshNeeded: () => void;
  onCatalogSynced: (catalog: CatalogPayload) => void;
}

function generateRoomCode(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let body = '';
  for (let i = 0; i < 4; i++) {
    body += ROOM_CODE_ALPHABET[(bytes[i] ?? 0) % ROOM_CODE_ALPHABET.length] ?? 'A';
  }
  return `${ROOM_CODE_PREFIX}${body}`;
}

function makeUuid(): string {
  return crypto.randomUUID();
}

function randomSeed(): number {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return (arr[0] ?? 1) | 0;
}

function countPickedSlots(participant: Participant): number {
  return participant.roster.slots.reduce((acc, s) => acc + (s.playerId !== null ? 1 : 0), 0);
}

function allSlotsFilled(participant: Participant): boolean {
  return (
    participant.roster.formationId !== null &&
    participant.roster.captainPlayerId !== null &&
    participant.roster.slots.every((s) => s.playerId !== null)
  );
}

export class RoomController {
  private readonly callbacks: ControllerCallbacks;
  private p2p: P2PRoomClient | null = null;
  private state: RoomState | null = null;
  private catalog: CatalogPayload | null = null;
  private playerMap = new Map<number, PlayerCatalogEntry>();
  private clubMap = new Map<number, ClubEntry>();
  private pool: DraftPoolManager | null = null;
  private appSettings: AppSettings | null = null;
  private isHost = false;
  private hostPeerId: string | null = null;
  private pendingHandover: {
    handoverId: string;
    state: RoomState;
    permanentPickedIds: number[];
    reservedByParticipant: Record<string, number[]>;
    pendingTradeSubmissions?: Record<string, TradeSubmission>;
    pendingTradeDrafts?: Record<string, TradeStepDraft>;
    fromPeerId: string;
  } | null = null;
  private pendingTradeSubmissions = new Map<string, TradeSubmission>();
  private pendingTradeDrafts = new Map<string, TradeStepDraft>();
  private lastExportedBytes: Uint8Array | null = null;
  private lastTransferBroadcastPct = new Map<string, number>();
  private pendingHostHandoverTargetId: string | null = null;
  private activeHandoverId: string | null = null;
  private activeActorIdOverride: string | null = null; // For Local Hotseat switcher

  constructor(callbacks: ControllerCallbacks) {
    this.callbacks = callbacks;
  }

  public setAppSettings(settings: AppSettings): void {
    this.appSettings = settings;
  }

  public setCatalog(catalog: CatalogPayload): void {
    this.catalog = catalog;
    this.playerMap = new Map(catalog.players.map((p) => [p.playerId, p]));
    this.clubMap = new Map(catalog.clubs.map((c) => [c.teamId, c]));
    if (this.state && this.isHost && !this.pool) {
      this.pool = new DraftPoolManager(catalog.players, catalog.managers, this.state.seed);
      this.hydratePoolFromState(this.state);
    }
  }

  public setHotseatActorId(id: string | null): void {
    this.activeActorIdOverride = id;
  }

  public getState(): RoomState | null {
    return this.state;
  }

  public getSelfParticipantId(): string {
    if (this.state && this.state.playMode === 'LOCAL_HOTSEAT' && this.activeActorIdOverride) {
      return this.activeActorIdOverride;
    }
    return this.appSettings?.playerToken ?? 'local-self';
  }

  public isLocalHost(): boolean {
    return this.isHost;
  }

  private emitError(code: OpdErrorCode, message: string, details?: Record<string, string | number | boolean | null>): void {
    this.callbacks.onError({ code, message, details });
  }

  private commitHostState(next: RoomState, autosave = true): void {
    const bumped: RoomState = {
      ...next,
      stateVersion: (this.state?.stateVersion ?? 0) + 1,
      updatedAt: Date.now(),
    };
    this.state = bumped;
    this.callbacks.onStateChange(bumped);
    if (autosave) {
      this.callbacks.onAutosave(bumped);
    }
    if (this.p2p && bumped.playMode === 'ONLINE') {
      void this.p2p.sendMessage({
        type: 'STATE_SNAPSHOT',
        state: bumped as unknown as Extract<P2PMessage, { type: 'STATE_SNAPSHOT' }>['state'],
      });
    }
  }

  private hydratePoolFromState(state: RoomState): void {
    if (!this.catalog) return;
    this.pool = new DraftPoolManager(this.catalog.players, this.catalog.managers, state.seed);
    const permanent: number[] = [];
    const reserved: Record<string, number[]> = {};
    for (const p of state.participants) {
      for (const s of p.roster.slots) {
        if (s.playerId !== null) permanent.push(s.playerId);
      }
      if (p.activeOffer && (p.activeOffer.kind === 'CAPTAIN' || p.activeOffer.kind === 'PLAYER')) {
        reserved[p.id] = [...p.activeOffer.candidateIds];
      }
    }
    this.pool.hydrateState(permanent, reserved);
  }

  private makeParticipant(
    id: string,
    name: string,
    isHost: boolean,
    peerId: string | null,
    joinedOrder: number,
    remoteOnly: boolean,
    hasBaseSquad: boolean,
  ): Participant {
    return {
      id,
      peerId,
      name: name.trim().slice(0, 32) || 'Player',
      isHost,
      connected: true,
      remoteOnly,
      hasBaseSquad,
      clubId: null,
      joinedOrder,
      roster: createEmptyRoster(),
      pickedCount: 0,
      syncStatus: remoteOnly ? 'SKIPPED_REMOTE' : 'PENDING',
      syncProgress: remoteOnly ? 100 : 0,
      activeOffer: null,
    };
  }

  public async createOnlineRoom(settingsOverride?: Partial<RoomSettings>): Promise<string | null> {
    if (!this.appSettings) return null;
    if (!this.catalog) {
      this.emitError('NO_BASE_SQUADS_FOUND', 'Load FC 27 catalog before creating an online room.');
      return null;
    }
    await this.leaveRoom();
    const roomCode = generateRoomCode();
    const seed = randomSeed();
    this.isHost = true;
    this.pool = new DraftPoolManager(this.catalog.players, this.catalog.managers, seed);

    const p2p = this.createP2PClient(true);
    this.p2p = p2p;
    const selfPeerId = await p2p.join(roomCode, true, this.appSettings.turnConfig);
    this.hostPeerId = selfPeerId;

    const hostParticipant = this.makeParticipant(
      this.appSettings.playerToken,
      this.appSettings.eaId,
      true,
      selfPeerId,
      0,
      this.appSettings.remoteOnlyMode,
      true,
    );

    const roomState: RoomState = {
      sessionId: makeUuid(),
      roomCode,
      playMode: 'ONLINE',
      phase: 'LOBBY',
      stateVersion: 1,
      hostParticipantId: hostParticipant.id,
      settings: { ...DEFAULT_ROOM_SETTINGS, ...settingsOverride },
      baseFileSha256: this.catalog.baseFileSha256,
      baseFileName: this.catalog.baseFileName,
      participants: [hostParticipant],
      liveFeed: [],
      trade: null,
      syncMeta: null,
      tournament: null,
      exportedFileName: null,
      seed,
      updatedAt: Date.now(),
    };
    this.state = roomState;
    this.callbacks.onStateChange(roomState);
    this.callbacks.onAutosave(roomState);
    return roomCode;
  }

  public async resumeOnlineRoomAsHost(saved: RoomState): Promise<string | null> {
    if (!this.appSettings) return null;
    if (!this.catalog) {
      this.emitError('NO_BASE_SQUADS_FOUND', 'Load FC 27 catalog before resuming room.');
      return null;
    }
    await this.leaveRoom();
    this.isHost = true;
    const p2p = this.createP2PClient(true);
    this.p2p = p2p;
    const selfPeerId = await p2p.join(saved.roomCode, true, this.appSettings.turnConfig);
    this.hostPeerId = selfPeerId;

    const participants = saved.participants.map((p) =>
      p.id === saved.hostParticipantId ? { ...p, peerId: selfPeerId, connected: true } : { ...p, connected: false },
    );
    const recoveredTrade =
      saved.phase === 'PES_TRADE' && saved.trade && saved.trade.subPhase === 'SELECTING'
        ? createBlindTradeState(
            saved.trade.totalRounds,
            saved.trade.lockCount,
            saved.trade.currentRound,
            saved.trade.completedTrades,
          )
        : saved.trade;
    const next: RoomState = {
      ...saved,
      trade: recoveredTrade,
      participants,
      updatedAt: Date.now(),
    };
    this.hydratePoolFromState(next);
    this.state = next;
    this.callbacks.onStateChange(next);
    this.callbacks.onAutosave(next);
    return saved.roomCode;
  }

  public async joinOnlineRoom(roomCode: string, turnConfig?: TurnConfig | null): Promise<boolean> {
    if (!this.appSettings) return false;
    await this.leaveRoom();
    this.isHost = false;
    this.hostPeerId = null;

    const p2p = this.createP2PClient(false);
    this.p2p = p2p;
    await p2p.join(roomCode, false, turnConfig ?? this.appSettings.turnConfig);
    return true;
  }

  public createLocalSession(mode: Extract<PlayMode, 'LOCAL_HOTSEAT' | 'LOCAL_SOLO'>, playerNames: string[]): void {
    if (!this.appSettings || !this.catalog) {
      this.emitError('NO_BASE_SQUADS_FOUND', 'Load FC 27 catalog first.');
      return;
    }
    if (this.p2p) {
      const oldP2p = this.p2p;
      this.p2p = null;
      void oldP2p.leave();
    }
    this.pendingTradeSubmissions.clear();
    this.pendingTradeDrafts.clear();
    this.lastTransferBroadcastPct.clear();
    this.lastExportedBytes = null;
    this.hostPeerId = null;
    this.pendingHandover = null;
    this.activeHandoverId = null;
    this.pendingHostHandoverTargetId = null;
    this.callbacks.onStageChange('IDLE');
    this.isHost = true;
    const seed = randomSeed();
    this.pool = new DraftPoolManager(this.catalog.players, this.catalog.managers, seed);

    const names = mode === 'LOCAL_SOLO' ? [playerNames[0] || this.appSettings.eaId] : playerNames.slice(0, MAX_PLAYERS);
    const participants = names.map((n, idx) =>
      this.makeParticipant(
        idx === 0 ? this.appSettings!.playerToken : `local-p-${idx + 1}-${makeUuid().slice(0, 6)}`,
        n,
        idx === 0,
        null,
        idx,
        false,
        true,
      ),
    );
    this.activeActorIdOverride = participants[0]?.id ?? null;

    const state: RoomState = {
      sessionId: makeUuid(),
      roomCode: mode === 'LOCAL_SOLO' ? 'SOLO' : 'LOCAL',
      playMode: mode,
      phase: 'TEAM_SELECT',
      stateVersion: 1,
      hostParticipantId: participants[0]!.id,
      settings: {
        ...DEFAULT_ROOM_SETTINGS,
        gameMode: mode === 'LOCAL_SOLO' ? 'FRIENDLY_1V1' : participants.length === 2 ? 'FRIENDLY_1V1' : 'TOURNAMENT',
        enablePesTrade: false,
        tradeLockCount: 1,
        funMultiplier: 'NONE',
        enableThirdPlace: participants.length >= 4,
      },
      baseFileSha256: this.catalog.baseFileSha256,
      baseFileName: this.catalog.baseFileName,
      participants,
      liveFeed: [],
      trade: null,
      syncMeta: null,
      tournament: null,
      exportedFileName: null,
      seed,
      updatedAt: Date.now(),
    };
    this.state = state;
    this.callbacks.onStateChange(state);
    this.callbacks.onAutosave(state);
  }

  private createP2PClient(asHost: boolean): P2PRoomClient {
    return new P2PRoomClient({
      onStageChange: (stage) => this.callbacks.onStageChange(stage),
      onNatWarning: () => this.callbacks.onNatWarning(),
      onError: (code, detail) => {
        if (code === 'ROOM_NOT_FOUND_OR_HOST_OFFLINE') {
          this.emitError('ROOM_NOT_FOUND_OR_HOST_OFFLINE', 'Room not found or host is offline.');
        } else if (code === 'ROOM_FULL') {
          this.emitError('ROOM_FULL', detail ?? 'Room is full (max 8 players).');
        } else if (code === 'NAT_TIMEOUT') {
          this.emitError('NAT_TIMEOUT', 'WebRTC connection timed out. Configure a TURN server if behind CGNAT.');
        }
      },
      onPeerJoin: (peerId) => {
        if (asHost && this.isHost && this.state) {
          void this.p2p?.sendMessage(
            {
              type: 'HOST_HELLO',
              hostPeerId: this.p2p.getSelfPeerId() ?? '',
              hostParticipantId: this.state.hostParticipantId,
              roomCode: this.state.roomCode,
              stateVersion: this.state.stateVersion,
              protocolVersion: PROTOCOL_VERSION,
              appVersion: APP_VERSION,
            },
            peerId,
          );
        } else if (!asHost && this.appSettings) {
          void this.p2p?.sendMessage(
            {
              type: 'CLIENT_HELLO',
              playerToken: this.appSettings.playerToken,
              name: this.appSettings.eaId,
              remoteOnly: this.appSettings.remoteOnlyMode,
              hasBaseSquad: !this.appSettings.remoteOnlyMode && Boolean(this.catalog),
              baseFileSha256: this.catalog?.baseFileSha256 ?? null,
              protocolVersion: PROTOCOL_VERSION,
              appVersion: APP_VERSION,
            },
            peerId,
          );
        }
      },
      onPeerLeave: (peerId) => {
        if (this.isHost && this.state) {
          const participants = this.state.participants.map((p) =>
            p.peerId === peerId ? { ...p, connected: false } : p,
          );
          this.commitHostState({ ...this.state, participants }, true);
        } else if (peerId === this.hostPeerId) {
          // No automatic host migration — wait calmly for host to return!
          this.callbacks.onStageChange('HOST_DISCONNECTED');
          if (this.state) {
            const participants = this.state.participants.map((p) =>
              p.id === this.state!.hostParticipantId ? { ...p, connected: false } : p,
            );
            this.state = { ...this.state, participants };
            this.callbacks.onStateChange(this.state);
          }
        }
      },
      onMessage: (msg, peerId) => this.handleIncomingMessage(msg, peerId),
      onSquadReceiveProgress: (peerId, pct) => {
        if (!this.state) return;
        const selfId = this.getSelfParticipantId();
        const participants = this.state.participants.map((p) =>
          p.id === selfId ? { ...p, syncStatus: 'TRANSFERRING' as SyncStatus, syncProgress: pct } : p,
        );
        this.state = { ...this.state, participants };
        this.callbacks.onStateChange(this.state);
        void peerId;
      },
      onSquadBytes: (bytes, _peerId, meta) => {
        void this.handleReceivedSquadBytes(bytes, meta);
      },
      onCatalogBytes: (bytes, peerId) => {
        if (this.isHost) return;
        if (this.hostPeerId && peerId !== this.hostPeerId) return;
        try {
          const decoded = new TextDecoder().decode(bytes);
          const parsed = JSON.parse(decoded) as CatalogPayload;
          if (parsed && Array.isArray(parsed.players) && Array.isArray(parsed.clubs)) {
            this.setCatalog(parsed);
            this.callbacks.onCatalogSynced(parsed);
          }
        } catch {
          this.emitError('UNKNOWN', 'Failed to decode host player catalog.');
        }
      },
    });
  }

  private async handleReceivedSquadBytes(
    bytes: Uint8Array,
    meta?: { sha256?: string; fileName?: string },
  ): Promise<void> {
    if (!this.state?.syncMeta) return;
    if (this.appSettings?.remoteOnlyMode) {
      await this.reportMySyncStatus('SKIPPED_REMOTE', 100);
      return;
    }
    const expectedSha = meta?.sha256 ?? this.state.syncMeta.sha256;
    const fileName = meta?.fileName ?? this.state.syncMeta.fileName;
    const computed = await sha256Hex(bytes);
    if (computed !== expectedSha) {
      await this.reportMySyncStatus('FAILED', 0);
      this.emitError('SHA256_MISMATCH', 'Received squad file failed SHA-256 verification.');
      return;
    }

    const res = await window.opdApi.writeReceivedSquad({
      fileName,
      displayName: this.state.syncMeta.displayName,
      expectedSha256: expectedSha,
      bytes,
      overwrite: false,
      sessionId: this.state.sessionId,
    });
    if (!res.ok) {
      await this.reportMySyncStatus('FAILED', 0);
      this.emitError(res.code, res.message);
      return;
    }
    if (res.status === 'CONFLICT') {
      await this.reportMySyncStatus('CONFLICT', 100);
      this.callbacks.onSquadConflict({
        fileName,
        displayName: this.state.syncMeta.displayName,
        sha256: expectedSha,
        bytes,
      });
      return;
    }
    await this.reportMySyncStatus('SYNCED', 100);
  }

  public async resolveSquadConflictOverwrite(info: {
    fileName: string;
    displayName: string;
    sha256: string;
    bytes: Uint8Array;
  }): Promise<void> {
    const res = await window.opdApi.writeReceivedSquad({
      fileName: info.fileName,
      displayName: info.displayName,
      expectedSha256: info.sha256,
      bytes: info.bytes,
      overwrite: true,
      sessionId: this.state?.sessionId ?? null,
    });
    if (res.ok) {
      await this.reportMySyncStatus('SYNCED', 100);
    } else {
      await this.reportMySyncStatus('FAILED', 0);
      this.emitError(res.code, res.message);
    }
  }

  public async reportMySyncStatus(status: SyncStatus, progress: number): Promise<void> {
    if (!this.state) return;
    if (this.isHost) {
      const selfId = this.getSelfParticipantId();
      const participants = this.state.participants.map((p) =>
        p.id === selfId ? { ...p, syncStatus: status, syncProgress: progress } : p,
      );
      this.commitHostState({ ...this.state, participants });
    } else {
      await this.p2p?.sendMessage({ type: 'SQUAD_STATUS', status, progress }, this.hostPeerId ?? undefined);
    }
  }

  private handleIncomingMessage(msg: P2PMessage, peerId: string): void {
    if (msg.type === 'HOST_HELLO') {
      if (msg.protocolVersion !== PROTOCOL_VERSION) {
        this.emitError(
          'APP_VERSION_MISMATCH',
          `Protocol version mismatch (host v${msg.appVersion}, you v${APP_VERSION}).`,
        );
        return;
      }
      this.hostPeerId = peerId;
      this.p2p?.markHostHelloReceived();
      if (this.appSettings) {
        void this.p2p?.sendMessage(
          {
            type: 'CLIENT_HELLO',
            playerToken: this.appSettings.playerToken,
            name: this.appSettings.eaId,
            remoteOnly: this.appSettings.remoteOnlyMode,
            hasBaseSquad: !this.appSettings.remoteOnlyMode && Boolean(this.catalog),
            baseFileSha256: this.catalog?.baseFileSha256 ?? null,
            protocolVersion: PROTOCOL_VERSION,
            appVersion: APP_VERSION,
          },
          peerId,
        );
      }
      return;
    }

    if (msg.type === 'STATE_SNAPSHOT') {
      if (!this.isHost) {
        if (this.hostPeerId && peerId !== this.hostPeerId) return;
        if (!this.state || msg.state.stateVersion >= this.state.stateVersion) {
          this.state = msg.state;
          this.callbacks.onStateChange(msg.state);
        }
      }
      return;
    }

    if (msg.type === 'ACTION_REJECTED') {
      this.emitError(msg.code, msg.message, msg.details);
      return;
    }

    if (msg.type === 'OFFER_READY') {
      // Snapshot handles authoritative state update; offer arrives inside STATE_SNAPSHOT
      return;
    }

    if (msg.type === 'HISTORY_RECORD') {
      this.callbacks.onHistoryRecord(msg.entry);
      return;
    }

    if (msg.type === 'HOST_HANDOVER_SNAPSHOT') {
      this.pendingHandover = {
        handoverId: msg.handoverId,
        state: msg.state,
        permanentPickedIds: msg.permanentPickedIds,
        reservedByParticipant: msg.reservedByParticipant,
        pendingTradeSubmissions: msg.pendingTradeSubmissions,
        pendingTradeDrafts: msg.pendingTradeDrafts,
        fromPeerId: peerId,
      };
      const oldHost = msg.state.participants.find((p) => p.id === msg.state.hostParticipantId);
      this.callbacks.onHandoverRequest({
        handoverId: msg.handoverId,
        fromHostName: oldHost?.name ?? 'Host',
      });
      return;
    }

    if (msg.type === 'HOST_TRANSFERRED') {
      const amNewHost = msg.newHostParticipantId === this.appSettings?.playerToken;
      this.isHost = amNewHost;
      this.hostPeerId = msg.newHostPeerId;
      if (this.state) {
        const participants = this.state.participants.map((p) => ({
          ...p,
          isHost: p.id === msg.newHostParticipantId,
        }));
        this.state = {
          ...this.state,
          hostParticipantId: msg.newHostParticipantId,
          participants,
        };
        this.callbacks.onStateChange(this.state);
      }
      return;
    }

    // Host-authoritative handlers below
    if (!this.isHost || !this.state) return;

    if (msg.type === 'HOST_HANDOVER_ACK') {
      if (
        msg.handoverId !== this.activeHandoverId ||
        !this.pendingHostHandoverTargetId ||
        !this.p2p
      ) {
        return;
      }
      const target = this.state.participants.find((p) => p.id === this.pendingHostHandoverTargetId);
      this.activeHandoverId = null;
      this.pendingHostHandoverTargetId = null;
      if (!msg.accepted || !target || !target.peerId) return;

      this.isHost = false;
      this.hostPeerId = target.peerId;
      const participants = this.state.participants.map((p) => ({
        ...p,
        isHost: p.id === target.id,
      }));
      const next: RoomState = {
        ...this.state,
        hostParticipantId: target.id,
        participants,
        stateVersion: this.state.stateVersion + 1,
      };
      this.state = next;
      this.callbacks.onStateChange(next);
      void this.p2p.sendMessage({
        type: 'HOST_TRANSFERRED',
        newHostPeerId: target.peerId,
        newHostParticipantId: target.id,
        stateVersion: next.stateVersion,
      });
      return;
    }

    if (msg.type === 'CLIENT_HELLO') {
      if (msg.protocolVersion !== PROTOCOL_VERSION) {
        void this.p2p?.sendMessage(
          {
            type: 'ACTION_REJECTED',
            code: 'APP_VERSION_MISMATCH',
            message: `App version mismatch (host v${APP_VERSION}, client v${msg.appVersion}).`,
            stateVersion: this.state.stateVersion,
          },
          peerId,
        );
        return;
      }

      const existing = this.state.participants.find((p) => p.id === msg.playerToken);
      if (this.catalog && msg.baseFileSha256 !== this.catalog.baseFileSha256) {
        const clientCatalog: CatalogPayload = { ...this.catalog, baseFilePath: '' };
        const encoded = new TextEncoder().encode(JSON.stringify(clientCatalog));
        void this.p2p?.sendCatalogBytes(encoded, peerId);
      }
      if (existing) {
        // Reconnect existing player smoothly preserving roster, locks, offers!
        const participants = this.state.participants.map((p) =>
          p.id === msg.playerToken
            ? {
                ...p,
                peerId,
                name: msg.name,
                connected: true,
                remoteOnly: msg.remoteOnly,
                hasBaseSquad: msg.hasBaseSquad,
              }
            : p,
        );
        this.commitHostState({ ...this.state, participants });
        return;
      }

      if (this.state.phase !== 'LOBBY' && this.state.phase !== 'TEAM_SELECT') {
        void this.p2p?.sendMessage(
          {
            type: 'ACTION_REJECTED',
            code: 'DRAFT_ALREADY_STARTED',
            message: 'Draft has already started.',
            stateVersion: this.state.stateVersion,
          },
          peerId,
        );
        return;
      }

      if (this.state.participants.length >= MAX_PLAYERS) {
        void this.p2p?.sendMessage(
          {
            type: 'ACTION_REJECTED',
            code: 'ROOM_FULL',
            message: 'Room is full (8/8).',
            stateVersion: this.state.stateVersion,
          },
          peerId,
        );
        return;
      }

      const newbie = this.makeParticipant(
        msg.playerToken,
        msg.name,
        false,
        peerId,
        this.state.participants.length,
        msg.remoteOnly,
        msg.hasBaseSquad,
      );
      this.commitHostState({
        ...this.state,
        participants: [...this.state.participants, newbie],
      });
      return;
    }

    const sender = this.state.participants.find((p) => p.peerId === peerId);
    if (!sender) return;

    const reject = (code: OpdErrorCode, message: string): void => {
      void this.p2p?.sendMessage(
        { type: 'ACTION_REJECTED', code, message, stateVersion: this.state?.stateVersion ?? 0 },
        peerId,
      );
    };

    switch (msg.type) {
      case 'UPDATE_SETTINGS':
        if (!sender.isHost) {
          reject('INVALID_STATE', 'Only host can change room settings.');
          return;
        }
        this.applySettings(msg.settings);
        break;
      case 'SELECT_CLUB':
        this.applyClubSelect(sender.id, msg.clubId, reject);
        break;
      case 'REQUEST_OFFER':
        this.applyRequestOffer(sender.id, msg.kind, msg.slotIndex, reject);
        break;
      case 'PICK_CARD':
        this.applyPickCard(sender.id, msg.offerId, msg.candidateId, reject);
        break;
      case 'SWAP_SLOTS':
        this.applySwapSlots(sender.id, msg.slotA, msg.slotB);
        break;
      case 'SET_CAPTAIN':
        this.applySetCaptain(sender.id, msg.playerId);
        break;
      case 'SET_READY':
        this.applySetReady(sender.id, msg.ready, reject);
        break;
      case 'SUBMIT_BLIND_TRADE':
        this.applySubmitBlindTrade(sender.id, msg.submission, reject);
        break;
      case 'SUBMIT_TRADE_STEP':
        this.applySubmitTradeStep(sender.id, msg.step, msg.playerId, msg.targetParticipantId, reject);
        break;
      case 'ADVANCE_TRADE_REVEAL':
        if (!sender.isHost) {
          reject('INVALID_STATE', 'Only host can advance trade reveal.');
          return;
        }
        this.applyAdvanceTradeReveal();
        break;
      case 'SQUAD_STATUS': {
        const participants = this.state.participants.map((p) =>
          p.id === sender.id ? { ...p, syncStatus: msg.status, syncProgress: msg.progress } : p,
        );
        if (participants.every((p) => p.syncStatus === 'SYNCED' || p.syncStatus === 'SKIPPED_REMOTE')) {
          this.lastExportedBytes = null;
        }
        this.commitHostState({ ...this.state, participants });
        break;
      }
      default:
        break;
    }
  }

  // ---- Public Actions (routed locally if Host/Local, or P2P if Client) ----

  public updateSettings(settings: RoomSettings): void {
    if (!this.state || !this.isHost) return;
    this.applySettings(settings);
  }

  private applySettings(settings: RoomSettings): void {
    if (!this.state) return;
    const normalized: RoomSettings = {
      ...settings,
      tradeLockCount: 1,
      funMultiplier: 'NONE',
      enableThirdPlace:
        settings.gameMode === 'TOURNAMENT' &&
        this.state.participants.length >= 4 &&
        settings.enableThirdPlace,
    };
    this.commitHostState({ ...this.state, settings: normalized });
  }

  public advanceToTeamSelect(): void {
    if (!this.state || !this.isHost) return;
    this.commitHostState({ ...this.state, phase: 'TEAM_SELECT' });
  }

  public selectClub(clubId: number, actorId?: string): void {
    const id = actorId ?? this.getSelfParticipantId();
    if (!this.state) return;
    if (this.isHost) {
      this.applyClubSelect(id, clubId, (c, m) => this.emitError(c, m));
    } else {
      void this.p2p?.sendMessage({ type: 'SELECT_CLUB', clubId }, this.hostPeerId ?? undefined);
    }
  }

  private applyClubSelect(
    participantId: string,
    clubId: number,
    reject: (c: OpdErrorCode, m: string) => void,
  ): void {
    if (!this.state) return;
    const taken = this.state.participants.some((p) => p.id !== participantId && p.clubId === clubId);
    if (taken) {
      reject('CLUB_TAKEN', 'This club is already selected by another player.');
      return;
    }
    const participants = this.state.participants.map((p) =>
      p.id === participantId ? { ...p, clubId } : p,
    );
    this.commitHostState({ ...this.state, participants });
  }

  public startDraft(): void {
    if (!this.state || !this.isHost) return;
    if (this.state.playMode === 'ONLINE' && this.state.participants.length < 2) {
      this.emitError('INSUFFICIENT_PLAYERS', 'At least 2 players are required for online draft.');
      return;
    }
    if (this.state.participants.some((p) => p.clubId === null)) {
      this.emitError('INVALID_STATE', 'Every player must select a club before starting the draft.');
      return;
    }
    if (!this.catalog || !this.pool) {
      this.emitError('NO_BASE_SQUADS_FOUND', 'Catalog is not loaded.');
      return;
    }
    const participants = this.state.participants.map((p) => ({
      ...p,
      roster: createEmptyRoster(),
      pickedCount: 0,
      activeOffer: this.pool!.createFormationOffer(),
    }));
    this.commitHostState({
      ...this.state,
      phase: 'DRAFTING',
      liveFeed: [],
      trade: null,
      tournament: null,
      syncMeta: null,
      exportedFileName: null,
      participants,
    });
  }

  public requestOffer(
    kind: DraftOffer['kind'],
    slotIndex: number | null,
    actorId?: string,
  ): void {
    const id = actorId ?? this.getSelfParticipantId();
    if (!this.state) return;
    if (this.isHost) {
      this.applyRequestOffer(id, kind, slotIndex, (c, m) => this.emitError(c, m));
    } else {
      void this.p2p?.sendMessage({ type: 'REQUEST_OFFER', kind, slotIndex }, this.hostPeerId ?? undefined);
    }
  }

  private applyRequestOffer(
    participantId: string,
    kind: DraftOffer['kind'],
    slotIndex: number | null,
    reject: (c: OpdErrorCode, m: string) => void,
  ): void {
    if (!this.state || !this.pool) return;
    if (this.state.phase !== 'DRAFTING') {
      reject('INVALID_STATE', 'Draft is not active.');
      return;
    }
    const participant = this.state.participants.find((p) => p.id === participantId);
    if (!participant) return;

    let offer: DraftOffer;
    if (kind === 'FORMATION') {
      offer = this.pool.createFormationOffer();
    } else if (kind === 'CAPTAIN') {
      if (participant.roster.formationId === null) {
        reject('INVALID_STATE', 'Choose a formation first.');
        return;
      }
      offer = this.pool.createCaptainOffer(
        participantId,
        this.state.settings.funMultiplier,
        this.state.participants.length,
      );
    } else if (kind === 'MANAGER') {
      reject('INVALID_STATE', 'Manager selection is disabled.');
      return;
    } else {
      if (slotIndex === null) {
        reject('SLOT_INVALID', 'Missing draft slot index.');
        return;
      }
      const slot = participant.roster.slots[slotIndex];
      if (!slot || slot.playerId !== null) {
        reject('SLOT_INVALID', 'This slot is already filled or invalid.');
        return;
      }
      offer = this.pool.createSlotOffer(participantId, slot, this.state.settings.funMultiplier);
    }

    const participants = this.state.participants.map((p) =>
      p.id === participantId ? { ...p, activeOffer: offer } : p,
    );
    this.commitHostState({ ...this.state, participants, liveFeed: [] });
  }

  public pickCard(offerId: string, candidateId: number, actorId?: string): void {
    const id = actorId ?? this.getSelfParticipantId();
    if (!this.state) return;
    if (this.isHost) {
      this.applyPickCard(id, offerId, candidateId, (c, m) => this.emitError(c, m));
    } else {
      void this.p2p?.sendMessage({ type: 'PICK_CARD', offerId, candidateId }, this.hostPeerId ?? undefined);
    }
  }

  private applyPickCard(
    participantId: string,
    offerId: string,
    candidateId: number,
    reject: (c: OpdErrorCode, m: string) => void,
  ): void {
    if (!this.state || !this.pool) return;
    const participant = this.state.participants.find((p) => p.id === participantId);
    if (!participant?.activeOffer || participant.activeOffer.offerId !== offerId) {
      reject('STALE_VERSION', 'Offer has expired or does not match.');
      return;
    }
    const offer = participant.activeOffer;
    if (!offer.candidateIds.includes(candidateId)) {
      reject('PLAYER_UNAVAILABLE', 'Selected card is not in your current offer.');
      return;
    }

    let nextRoster = participant.roster;
    let nextActiveOffer: DraftOffer | null = null;

    if (offer.kind === 'FORMATION') {
      nextRoster = applyFormationToRoster(nextRoster, candidateId);
      // Automatically deal Captain offer right after Formation is chosen!
      nextActiveOffer = this.pool.createCaptainOffer(
        participantId,
        this.state.settings.funMultiplier,
        this.state.participants.length,
      );
    } else if (offer.kind === 'CAPTAIN') {
      if (!this.pool.commitPlayerPick(participantId, candidateId)) {
        reject('PLAYER_UNAVAILABLE', 'This captain is no longer available.');
        return;
      }
      const pEntry = this.playerMap.get(candidateId);
      const bestSlot = pEntry ? findBestSlotForCaptain(nextRoster, pEntry) : 0;
      nextRoster = {
        ...nextRoster,
        captainPlayerId: candidateId,
        slots: nextRoster.slots.map((s) =>
          s.slotIndex === bestSlot ? { ...s, playerId: candidateId } : s,
        ),
      };
    } else if (offer.kind === 'MANAGER') {
      reject('INVALID_STATE', 'Manager selection is disabled.');
      return;
    } else {
      if (offer.slotIndex === null) return;
      if (!this.pool.commitPlayerPick(participantId, candidateId)) {
        reject('PLAYER_UNAVAILABLE', 'This player is no longer available.');
        return;
      }
      nextRoster = {
        ...nextRoster,
        slots: nextRoster.slots.map((s) =>
          s.slotIndex === offer.slotIndex ? { ...s, playerId: candidateId } : s,
        ),
      };
    }

    const updated: Participant = {
      ...participant,
      roster: nextRoster,
      pickedCount: nextRoster.slots.reduce((acc, s) => acc + (s.playerId !== null ? 1 : 0), 0),
      activeOffer: nextActiveOffer,
    };

    const participants = this.state.participants.map((p) => (p.id === participantId ? updated : p));
    this.commitHostState({ ...this.state, participants, liveFeed: [] });
  }

  public releaseOffer(participantId: string): void {
    if (!this.state || !this.isHost || !this.pool) return;
    this.pool.releaseOffer(participantId);
    const participants = this.state.participants.map((p) =>
      p.id === participantId ? { ...p, activeOffer: null } : p,
    );
    this.commitHostState({ ...this.state, participants });
  }

  public swapSlots(slotA: number, slotB: number, actorId?: string): void {
    const id = actorId ?? this.getSelfParticipantId();
    if (!this.state) return;
    if (this.isHost) {
      this.applySwapSlots(id, slotA, slotB);
    } else {
      void this.p2p?.sendMessage({ type: 'SWAP_SLOTS', slotA, slotB }, this.hostPeerId ?? undefined);
    }
  }

  private applySwapSlots(participantId: string, slotA: number, slotB: number): void {
    if (!this.state) return;
    const participants = this.state.participants.map((p) =>
      p.id === participantId ? { ...p, roster: swapRosterSlots(p.roster, slotA, slotB) } : p,
    );
    this.commitHostState({ ...this.state, participants });
  }

  public setCaptain(playerId: number, actorId?: string): void {
    const id = actorId ?? this.getSelfParticipantId();
    if (!this.state) return;
    if (this.isHost) {
      this.applySetCaptain(id, playerId);
    } else {
      void this.p2p?.sendMessage({ type: 'SET_CAPTAIN', playerId }, this.hostPeerId ?? undefined);
    }
  }

  private applySetCaptain(participantId: string, playerId: number): void {
    if (!this.state) return;
    const participants = this.state.participants.map((p) => {
      if (p.id !== participantId) return p;
      const hasPlayer = p.roster.slots.some((s) => s.playerId === playerId);
      if (!hasPlayer) return p;
      return { ...p, roster: { ...p.roster, captainPlayerId: playerId } };
    });
    this.commitHostState({ ...this.state, participants });
  }

  public setReady(ready: boolean, actorId?: string): void {
    const id = actorId ?? this.getSelfParticipantId();
    if (!this.state) return;
    if (this.isHost) {
      this.applySetReady(id, ready, (c, m) => this.emitError(c, m));
    } else {
      void this.p2p?.sendMessage({ type: 'SET_READY', ready }, this.hostPeerId ?? undefined);
    }
  }

  private applySetReady(
    participantId: string,
    ready: boolean,
    reject: (c: OpdErrorCode, m: string) => void,
  ): void {
    if (!this.state) return;
    const participant = this.state.participants.find((p) => p.id === participantId);
    if (!participant) return;
    if (ready && !allSlotsFilled(participant)) {
      reject('INSUFFICIENT_PLAYERS', 'Complete formation and all 23 players before readying up.');
      return;
    }

    const participants = this.state.participants.map((p) =>
      p.id === participantId
        ? { ...p, roster: { ...p.roster, isReady: ready }, pickedCount: countPickedSlots(p) }
        : p,
    );

    const allReady = participants.every((p) => p.roster.isReady);
    if (!allReady) {
      this.commitHostState({ ...this.state, participants, liveFeed: [] });
      return;
    }

    if (this.state.playMode === 'LOCAL_SOLO' || !this.state.settings.enablePesTrade || participants.length < 2) {
      this.commitHostState({
        ...this.state,
        phase: 'EXPORTING',
        participants,
        liveFeed: [],
      });
      void this.runHostExport();
    } else {
      this.pendingTradeSubmissions.clear();
      this.pendingTradeDrafts.clear();
      this.commitHostState({
        ...this.state,
        phase: 'PES_TRADE',
        trade: createBlindTradeState(
          this.state.settings.tradeRoundCount,
          1,
        ),
        participants,
        liveFeed: [],
      });
    }
  }

  public submitTradeStep(
    step: TradeSelectionStep,
    playerId: number,
    targetParticipantId?: string,
    actorId?: string,
  ): void {
    const id = actorId ?? this.getSelfParticipantId();
    if (!this.state) return;
    if (this.isHost) {
      this.applySubmitTradeStep(id, step, playerId, targetParticipantId, (c, m) => this.emitError(c, m));
    } else {
      void this.p2p?.sendMessage(
        {
          type: 'SUBMIT_TRADE_STEP',
          step,
          playerId,
          ...(targetParticipantId ? { targetParticipantId } : {}),
        },
        this.hostPeerId ?? undefined,
      );
    }
  }

  private applySubmitTradeStep(
    participantId: string,
    step: TradeSelectionStep,
    playerId: number,
    targetParticipantId: string | undefined,
    reject: (c: OpdErrorCode, m: string) => void,
  ): void {
    if (!this.state?.trade || this.state.trade.subPhase !== 'SELECTING') {
      reject('INVALID_STATE', 'Trade selection is not open right now.');
      return;
    }
    const trade = this.state.trade;
    if (step !== trade.selectionStep) {
      reject('STALE_VERSION', 'Waiting for all players to complete the current trade step.');
      return;
    }
    const actor = this.state.participants.find((p) => p.id === participantId);
    if (!actor) return;

    const existingDraft = this.pendingTradeDrafts.get(participantId);
    const check = validateTradeStep(
      actor,
      step,
      playerId,
      targetParticipantId,
      existingDraft,
      this.state.participants,
    );
    if (!check.ok) {
      reject(check.code, check.message);
      return;
    }

    const nextDraft: TradeStepDraft =
      step === 'TARGET'
        ? { ...existingDraft, targetParticipantId, targetPlayerId: playerId }
        : step === 'PROTECT'
          ? { ...existingDraft, protectedPlayerId: playerId }
          : { ...existingDraft, unwantedPlayerId: playerId };
    this.pendingTradeDrafts.set(participantId, nextDraft);

    const stepSubmitted = trade.stepSubmittedParticipantIds.includes(participantId)
      ? [...trade.stepSubmittedParticipantIds]
      : [...trade.stepSubmittedParticipantIds, participantId];
    const submittedIds =
      step === 'UNWANTED'
        ? trade.submittedParticipantIds.includes(participantId)
          ? [...trade.submittedParticipantIds]
          : [...trade.submittedParticipantIds, participantId]
        : [...trade.submittedParticipantIds];

    this.advanceTradeStepIfReady(stepSubmitted, submittedIds);
  }

  private advanceTradeStepIfReady(stepSubmitted: string[], submittedIds: string[]): void {
    if (!this.state?.trade || this.state.trade.subPhase !== 'SELECTING') return;
    const trade = this.state.trade;
    const allStepDone = this.state.participants.every((p) => stepSubmitted.includes(p.id));

    if (!allStepDone) {
      this.commitHostState({
        ...this.state,
        trade: {
          ...trade,
          stepSubmittedParticipantIds: stepSubmitted,
          submittedParticipantIds: submittedIds,
        },
      });
      return;
    }

    if (trade.selectionStep === 'TARGET') {
      this.commitHostState({
        ...this.state,
        trade: {
          ...trade,
          selectionStep: 'PROTECT',
          stepSubmittedParticipantIds: [],
          submittedParticipantIds: submittedIds,
        },
      });
      return;
    }

    if (trade.selectionStep === 'PROTECT') {
      this.commitHostState({
        ...this.state,
        trade: {
          ...trade,
          selectionStep: 'UNWANTED',
          stepSubmittedParticipantIds: [],
          submittedParticipantIds: submittedIds,
        },
      });
      return;
    }

    // All participants finished Step 3 (UNWANTED) -> materialize full submissions & enter REVEAL_TARGETS
    this.pendingTradeSubmissions.clear();
    for (const p of this.state.participants) {
      const d = this.pendingTradeDrafts.get(p.id);
      if (d?.targetParticipantId && d.targetPlayerId && d.protectedPlayerId && d.unwantedPlayerId) {
        this.pendingTradeSubmissions.set(p.id, {
          protectedPlayerIds: [d.protectedPlayerId],
          targetParticipantId: d.targetParticipantId,
          targetPlayerId: d.targetPlayerId,
          unwantedPlayerId: d.unwantedPlayerId,
        });
      }
    }
    this.pendingTradeDrafts.clear();

    this.commitHostState({
      ...this.state,
      trade: {
        ...trade,
        subPhase: 'REVEAL_TARGETS',
        stepSubmittedParticipantIds: stepSubmitted,
        submittedParticipantIds: this.state.participants.map((p) => p.id),
        revealedTargets: buildRevealedTargets(this.pendingTradeSubmissions),
        revealedResults: [],
      },
    });
  }

  public submitBlindTrade(submission: TradeSubmission, actorId?: string): void {
    const id = actorId ?? this.getSelfParticipantId();
    if (!this.state) return;
    if (this.isHost) {
      this.applySubmitBlindTrade(id, submission, (c, m) => this.emitError(c, m));
    } else {
      void this.p2p?.sendMessage(
        {
          type: 'SUBMIT_BLIND_TRADE',
          submission: submission as unknown as Extract<P2PMessage, { type: 'SUBMIT_BLIND_TRADE' }>['submission'],
        },
        this.hostPeerId ?? undefined,
      );
    }
  }

  private applySubmitBlindTrade(
    participantId: string,
    submission: TradeSubmission,
    reject: (c: OpdErrorCode, m: string) => void,
  ): void {
    if (!this.state?.trade || this.state.trade.subPhase !== 'SELECTING') {
      reject('INVALID_STATE', 'Trade selection is not open right now.');
      return;
    }
    const actor = this.state.participants.find((p) => p.id === participantId);
    if (!actor) return;

    const check = validateTradeSubmission(
      actor,
      submission,
      this.state.participants,
      this.state.trade.lockCount,
    );
    if (!check.ok) {
      reject(check.code, check.message);
      return;
    }

    // Store strictly in Host memory until EVERY player submits (zero leaks in STATE_SNAPSHOT!)
    this.pendingTradeSubmissions.set(participantId, submission);
    const submittedIds = this.state.trade.submittedParticipantIds.includes(participantId)
      ? [...this.state.trade.submittedParticipantIds]
      : [...this.state.trade.submittedParticipantIds, participantId];

    const allSubmitted = this.state.participants.every((p) => submittedIds.includes(p.id));
    if (!allSubmitted) {
      this.commitHostState({
        ...this.state,
        trade: { ...this.state.trade, submittedParticipantIds: submittedIds },
      });
      return;
    }

    // Step 1 of dramatic reveal: show ONLY targets (protections stay hidden!)
    this.commitHostState({
      ...this.state,
      trade: {
        ...this.state.trade,
        subPhase: 'REVEAL_TARGETS',
        submittedParticipantIds: submittedIds,
        revealedTargets: buildRevealedTargets(this.pendingTradeSubmissions),
        revealedResults: [],
      },
    });
  }

  public advanceTradeReveal(): void {
    if (!this.state) return;
    if (this.isHost) {
      this.applyAdvanceTradeReveal();
    } else {
      void this.p2p?.sendMessage({ type: 'ADVANCE_TRADE_REVEAL' }, this.hostPeerId ?? undefined);
    }
  }

  private applyAdvanceTradeReveal(): void {
    if (!this.state?.trade) return;
    const trade = this.state.trade;

    if (trade.subPhase === 'REVEAL_TARGETS') {
      const outcome = resolveBlindTradeRound(
        this.state.participants,
        this.pendingTradeSubmissions,
        this.playerMap,
        trade.currentRound,
        this.state.seed,
      );
      this.commitHostState({
        ...this.state,
        participants: outcome.participants,
        trade: {
          ...trade,
          subPhase: 'REVEAL_RESULTS',
          revealedResults: outcome.results,
          completedTrades: [...trade.completedTrades, ...outcome.completedTrades],
        },
      });
      return;
    }

    if (trade.subPhase === 'REVEAL_RESULTS') {
      this.pendingTradeSubmissions.clear();
      this.pendingTradeDrafts.clear();
      if (trade.currentRound < trade.totalRounds) {
        this.commitHostState({
          ...this.state,
          trade: createBlindTradeState(
            trade.totalRounds,
            trade.lockCount,
            trade.currentRound + 1,
            trade.completedTrades,
          ),
        });
      } else {
        this.commitHostState({
          ...this.state,
          phase: 'EXPORTING',
          trade: { ...trade, subPhase: 'DONE' },
        });
        void this.runHostExport();
      }
    }
  }

  public async runHostExport(): Promise<void> {
    if (!this.isHost || !this.state || !this.catalog) return;

    const teams: ExportTeamInput[] = [];
    for (const p of this.state.participants) {
      if (p.clubId === null || p.roster.formationId === null || p.roster.captainPlayerId === null) {
        this.emitError('INVALID_STATE', `Incomplete roster for ${p.name}.`);
        return;
      }
      const ids = p.roster.slots.map((s) => s.playerId).filter((x): x is number => x !== null);
      if (ids.length !== SQUAD_SIZE) {
        this.emitError('INSUFFICIENT_PLAYERS', `${p.name} does not have 23 drafted players.`);
        return;
      }
      teams.push({
        participantId: p.id,
        clubId: p.clubId,
        formationId: p.roster.formationId,
        captainPlayerId: p.roster.captainPlayerId,
        managerId: null,
        squadPlayerIds: ids,
      });
    }

    const res = await window.opdApi.exportSquad({
      sessionId: this.state.sessionId,
      baseFilePath: this.catalog.baseFilePath,
      expectedBaseSha256: this.catalog.baseFileSha256,
      teams,
    });

    if (!res.ok) {
      if (res.code === 'BASE_FILE_CHANGED') {
        this.callbacks.onCatalogRefreshNeeded();
      }
      this.emitError(res.code, res.message);
      this.commitHostState({ ...this.state, phase: 'SYNCING_SQUAD' });
      return;
    }

    const meta = {
      fileName: res.result.fileName,
      displayName: res.result.displayName,
      byteLength: res.result.byteLength,
      sha256: res.result.sha256,
      exportedAt: new Date().toISOString(),
    };

    const bytes = await window.opdApi.readExportedSquadBytes(meta.fileName).catch(() => null);
    this.lastExportedBytes = bytes;

    const participants = this.state.participants.map((p) => {
      if (p.id === this.state!.hostParticipantId || this.state!.playMode !== 'ONLINE') {
        return { ...p, syncStatus: 'SYNCED' as SyncStatus, syncProgress: 100 };
      }
      if (p.remoteOnly) {
        return { ...p, syncStatus: 'SKIPPED_REMOTE' as SyncStatus, syncProgress: 100 };
      }
      return { ...p, syncStatus: 'PENDING' as SyncStatus, syncProgress: 0 };
    });

    this.commitHostState({
      ...this.state,
      phase: 'SYNCING_SQUAD',
      syncMeta: meta,
      exportedFileName: meta.fileName,
      participants,
    });

    if (this.state.playMode === 'ONLINE' && bytes && this.p2p) {
      void this.p2p.sendMessage({ type: 'SQUAD_META', meta });
      for (const p of this.state.participants) {
        if (p.id === this.state.hostParticipantId || p.remoteOnly || !p.peerId) continue;
        void this.transferSquadToPeer(p.id, p.peerId, bytes, meta.fileName, meta.sha256);
      }
    }
  }

  private async transferSquadToPeer(
    participantId: string,
    peerId: string,
    bytes: Uint8Array,
    fileName: string,
    sha256: string,
  ): Promise<void> {
    if (!this.p2p || !this.state) return;
    this.lastTransferBroadcastPct.set(participantId, -1);
    const ok = await this.p2p.sendSquadBytesWithRetry(bytes, peerId, fileName, sha256, (pct) => {
      if (!this.state) return;
      const participants = this.state.participants.map((p) =>
        p.id === participantId ? { ...p, syncStatus: 'TRANSFERRING' as SyncStatus, syncProgress: pct } : p,
      );
      const prev = this.lastTransferBroadcastPct.get(participantId) ?? -1;
      if (pct >= 100 || prev < 0 || pct - prev >= 10) {
        this.lastTransferBroadcastPct.set(participantId, pct);
        this.commitHostState({ ...this.state, participants }, false);
      } else {
        this.state = { ...this.state, participants };
        this.callbacks.onStateChange(this.state);
      }
    });
    this.lastTransferBroadcastPct.delete(participantId);
    if (!ok && this.state) {
      const participants = this.state.participants.map((p) =>
        p.id === participantId ? { ...p, syncStatus: 'FAILED' as SyncStatus, syncProgress: 0 } : p,
      );
      this.commitHostState({ ...this.state, participants });
    }
  }

  public async retrySendToPeer(participantId: string): Promise<void> {
    if (!this.isHost || !this.state?.syncMeta || !this.lastExportedBytes) return;
    const p = this.state.participants.find((x) => x.id === participantId);
    if (!p?.peerId) return;
    await this.transferSquadToPeer(
      p.id,
      p.peerId,
      this.lastExportedBytes,
      this.state.syncMeta.fileName,
      this.state.syncMeta.sha256,
    );
  }

  public async saveExportedSquadManually(): Promise<boolean> {
    if (!this.state?.syncMeta) return false;
    const savePath = await window.opdApi.pickSaveSquadPath(this.state.syncMeta.fileName);
    if (!savePath) return false;
    const bytes =
      this.lastExportedBytes ??
      (await window.opdApi.readExportedSquadBytes(this.state.syncMeta.fileName));
    const res = await window.opdApi.saveSquadToPath(savePath, bytes);
    return res.ok;
  }

  public async importSquadManually(): Promise<boolean> {
    if (!this.state?.syncMeta) return false;
    const picked = await window.opdApi.pickImportSquadFile();
    if (!picked) return false;
    if (picked.sha256 !== this.state.syncMeta.sha256) {
      this.emitError('SHA256_MISMATCH', 'Selected file SHA-256 does not match this session squad.');
      return false;
    }
    const res = await window.opdApi.writeReceivedSquad({
      fileName: this.state.syncMeta.fileName,
      displayName: this.state.syncMeta.displayName,
      expectedSha256: this.state.syncMeta.sha256,
      bytes: picked.bytes,
      overwrite: true,
      sessionId: this.state.sessionId,
    });
    if (res.ok) {
      await this.reportMySyncStatus('SYNCED', 100);
      return true;
    }
    this.emitError(res.code, res.message);
    return false;
  }

  public startTournament(): void {
    if (!this.isHost || !this.state) return;
    this.lastExportedBytes = null;
    if (this.state.playMode === 'LOCAL_SOLO' || this.state.participants.length < 2) {
      this.commitHostState({ ...this.state, phase: 'FINISHED' });
      return;
    }
    const tournament = generateBracket(
      this.state.participants.map((p) => p.id),
      this.state.settings.gameMode,
      this.state.settings.enableThirdPlace,
      this.state.seed,
    );
    this.commitHostState({ ...this.state, phase: 'TOURNAMENT', tournament });
  }

  public submitScore(
    matchId: string,
    scoreA: number,
    scoreB: number,
    penA: number | null,
    penB: number | null,
    isEdit = false,
  ): boolean {
    if (!this.isHost || !this.state?.tournament) return false;
    const res = isEdit
      ? editMatchScore(this.state.tournament, matchId, scoreA, scoreB, penA, penB)
      : submitMatchScore(this.state.tournament, matchId, scoreA, scoreB, penA, penB);
    if (!res.ok) {
      this.emitError(res.code, res.message);
      return false;
    }
    const finished = isTournamentFinished(res.state);
    const next: RoomState = {
      ...this.state,
      tournament: res.state,
      phase: finished ? 'FINISHED' : 'TOURNAMENT',
    };
    this.commitHostState(next);

    if (finished && this.catalog) {
      const entry: HistoryEntry = {
        id: next.sessionId,
        createdAt: new Date().toISOString(),
        playMode: next.playMode,
        gameMode: next.settings.gameMode,
        roomCode: next.roomCode,
        squadFileName: next.exportedFileName,
        participants: next.participants.map((p) => {
          const players: HistoryPlayerSnapshot[] = [];
          for (const slot of p.roster.slots) {
            if (slot.playerId === null) continue;
            const entry = this.playerMap.get(slot.playerId);
            if (!entry) continue;
            players.push({
              playerId: entry.playerId,
              name: entry.name,
              shortName: entry.shortName,
              overall: entry.overall,
              primaryPos: entry.primaryPos,
              portraitUrl: entry.portraitUrl,
              slotKind: slot.kind,
            });
          }
          return {
            id: p.id,
            name: p.name,
            clubId: p.clubId ?? 0,
            clubName: (p.clubId !== null ? this.clubMap.get(p.clubId)?.name : undefined) ?? 'Club',
            formationName: getFormationById(p.roster.formationId)?.label ?? '-',
            managerName: null,
            avgOverall: computeTeamAverageOverall(p.roster, this.playerMap, false),
            captainPlayerId: p.roster.captainPlayerId,
            playerIds: p.roster.slots.map((s) => s.playerId).filter((x): x is number => x !== null),
            players,
          };
        }),
        tournament: res.state,
      };
      this.callbacks.onHistoryRecord(entry);
      if (this.p2p && next.playMode === 'ONLINE') {
        void this.p2p.sendMessage({
          type: 'HISTORY_RECORD',
          entry: entry as unknown as Extract<P2PMessage, { type: 'HISTORY_RECORD' }>['entry'],
        });
      }
    }
    return true;
  }

  /** Manual Host Transfer — explicit opt-in only, never automatic */
  public requestHostTransfer(targetParticipantId: string): void {
    if (!this.isHost || !this.state || !this.pool || !this.p2p) return;
    const target = this.state.participants.find((p) => p.id === targetParticipantId && p.connected);
    if (!target?.peerId || target.id === this.state.hostParticipantId) return;
    if (target.remoteOnly || !target.hasBaseSquad) {
      this.emitError('INVALID_STATE', 'Target player does not have local FC 27 squad files to host.');
      return;
    }
    const handoverId = makeUuid();
    this.activeHandoverId = handoverId;
    this.pendingHostHandoverTargetId = targetParticipantId;
    const pendingObj: Record<string, TradeSubmission> = {};
    for (const [k, v] of this.pendingTradeSubmissions.entries()) pendingObj[k] = v;
    const pendingDraftsObj: Record<string, TradeStepDraft> = {};
    for (const [k, v] of this.pendingTradeDrafts.entries()) pendingDraftsObj[k] = v;
    void this.p2p.sendMessage(
      {
        type: 'HOST_HANDOVER_SNAPSHOT',
        handoverId,
        state: this.state as unknown as Extract<P2PMessage, { type: 'HOST_HANDOVER_SNAPSHOT' }>['state'],
        permanentPickedIds: this.pool.getPermanentPickedIds(),
        reservedByParticipant: this.pool.getReservedSnapshot(),
        pendingTradeSubmissions: pendingObj as unknown as Extract<
          P2PMessage,
          { type: 'HOST_HANDOVER_SNAPSHOT' }
        >['pendingTradeSubmissions'],
        pendingTradeDrafts: pendingDraftsObj as unknown as Extract<
          P2PMessage,
          { type: 'HOST_HANDOVER_SNAPSHOT' }
        >['pendingTradeDrafts'],
      },
      target.peerId,
    );
  }

  public respondToHandover(accepted: boolean): void {
    const req = this.pendingHandover;
    this.pendingHandover = null;
    if (!req || !this.p2p) return;
    if (accepted && this.catalog) {
      this.pool = new DraftPoolManager(this.catalog.players, this.catalog.managers, req.state.seed);
      this.pool.hydrateState(req.permanentPickedIds, req.reservedByParticipant);
      this.pendingTradeSubmissions.clear();
      if (req.pendingTradeSubmissions) {
        for (const [k, v] of Object.entries(req.pendingTradeSubmissions)) {
          this.pendingTradeSubmissions.set(k, v);
        }
      }
      this.pendingTradeDrafts.clear();
      if (req.pendingTradeDrafts) {
        for (const [k, v] of Object.entries(req.pendingTradeDrafts)) {
          this.pendingTradeDrafts.set(k, v);
        }
      }
      this.state = req.state;
      this.isHost = true;
    }
    void this.p2p.sendMessage(
      { type: 'HOST_HANDOVER_ACK', handoverId: req.handoverId, accepted },
      req.fromPeerId,
    );
  }

  public kickParticipant(participantId: string): void {
    if (!this.isHost || !this.state) return;
    if (participantId === this.state.hostParticipantId) return;
    const target = this.state.participants.find((p) => p.id === participantId);
    if (!target) return;
    const pickedIds = target.roster.slots
      .map((s) => s.playerId)
      .filter((id): id is number => id !== null);
    this.pool?.releaseParticipant(target.id, pickedIds, target.roster.managerId);
    this.pendingTradeSubmissions.delete(participantId);
    this.pendingTradeDrafts.delete(participantId);
    const participants = this.state.participants.filter((p) => p.id !== participantId);
    if (this.state.phase === 'PES_TRADE' && this.state.trade?.subPhase === 'SELECTING') {
      const nextStepSub = this.state.trade.stepSubmittedParticipantIds.filter((id) => id !== participantId);
      const nextSub = this.state.trade.submittedParticipantIds.filter((id) => id !== participantId);
      this.state = {
        ...this.state,
        participants,
        trade: {
          ...this.state.trade,
          stepSubmittedParticipantIds: nextStepSub,
          submittedParticipantIds: nextSub,
        },
      };
      if (participants.length >= 2) {
        this.advanceTradeStepIfReady(nextStepSub, nextSub);
        return;
      }
    }
    this.commitHostState({ ...this.state, participants });
  }

  public returnToLobby(): void {
    if (!this.isHost || !this.state) return;
    this.commitHostState({
      ...this.state,
      phase: 'LOBBY',
      liveFeed: [],
      trade: null,
      tournament: null,
      syncMeta: null,
      exportedFileName: null,
    });
  }

  public convertToSoloExport(): void {
    if (!this.isHost || !this.state) return;
    const allFilled = this.state.participants.every((p) => allSlotsFilled(p));
    const next: RoomState = {
      ...this.state,
      playMode: 'LOCAL_SOLO',
      settings: {
        ...this.state.settings,
        gameMode: 'FRIENDLY_1V1',
        enablePesTrade: false,
        enableThirdPlace: false,
      },
      phase: allFilled ? 'EXPORTING' : 'DRAFTING',
    };
    this.commitHostState(next);
    if (allFilled) {
      void this.runHostExport();
    }
  }

  public startNewDraftSameLobby(): void {
    if (!this.isHost || !this.state || !this.catalog) return;
    const newSeed = randomSeed();
    this.pendingTradeSubmissions.clear();
    this.pendingTradeDrafts.clear();
    this.lastTransferBroadcastPct.clear();
    this.lastExportedBytes = null;
    this.pool = new DraftPoolManager(this.catalog.players, this.catalog.managers, newSeed);
    const participants = this.state.participants.map((p) => ({
      ...p,
      clubId: null,
      roster: createEmptyRoster(),
      pickedCount: 0,
      syncStatus: p.remoteOnly ? ('SKIPPED_REMOTE' as SyncStatus) : ('PENDING' as SyncStatus),
      syncProgress: p.remoteOnly ? 100 : 0,
      activeOffer: null,
    }));
    this.commitHostState({
      ...this.state,
      sessionId: makeUuid(),
      phase: 'TEAM_SELECT',
      liveFeed: [],
      trade: null,
      syncMeta: null,
      tournament: null,
      exportedFileName: null,
      seed: newSeed,
      participants,
    });
  }

  public async leaveRoom(): Promise<void> {
    if (this.p2p) {
      await this.p2p.leave();
      this.p2p = null;
    }
    this.state = null;
    this.pool = null;
    this.pendingTradeSubmissions.clear();
    this.pendingTradeDrafts.clear();
    this.lastTransferBroadcastPct.clear();
    this.isHost = false;
    this.hostPeerId = null;
    this.pendingHandover = null;
    this.activeHandoverId = null;
    this.pendingHostHandoverTargetId = null;
    this.lastExportedBytes = null;
    this.activeActorIdOverride = null;
    this.callbacks.onStateChange(null);
    this.callbacks.onStageChange('IDLE');
  }
}
