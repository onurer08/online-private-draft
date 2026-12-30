import { joinRoom, type JsonValue, type MessageAction, type Room, type TurnServerConfig } from 'trystero';
import {
  DEFAULT_ICE_SERVERS,
  MAX_PLAYERS,
  NETWORK_TIMEOUTS,
  TRYSTERO_APP_ID,
  TRYSTERO_RELAYS,
} from '../../shared/constants';
import { p2pMessageSchema, type P2PMessage } from '../../shared/schemas';
import type { P2PConnectionStage, TurnConfig } from '../../shared/types';

export interface P2PRoomCallbacks {
  onStageChange: (stage: P2PConnectionStage) => void;
  onPeerJoin: (peerId: string) => void;
  onPeerLeave: (peerId: string) => void;
  onMessage: (msg: P2PMessage, peerId: string) => void;
  onSquadBytes: (bytes: Uint8Array, peerId: string, metadata?: { sha256?: string; fileName?: string }) => void;
  onCatalogBytes: (bytes: Uint8Array, peerId: string) => void;
  onSquadReceiveProgress: (peerId: string, progressPct: number) => void;
  onNatWarning: () => void;
  onError: (code: 'ROOM_NOT_FOUND_OR_HOST_OFFLINE' | 'ROOM_FULL' | 'RELAY_FAILED' | 'NAT_TIMEOUT', detail?: string) => void;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const arr = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < arr.length; i++) {
    hex += (arr[i] ?? 0).toString(16).padStart(2, '0');
  }
  return hex;
}

function buildTurnConfig(turn: TurnConfig | null): TurnServerConfig[] | undefined {
  if (!turn || !turn.urls.trim()) return undefined;
  return [
    {
      urls: turn.urls.trim(),
      username: turn.username.trim() || undefined,
      credential: turn.credential || undefined,
    },
  ];
}

export class P2PRoomClient {
  private room: Room | null = null;
  private ctrlAction: MessageAction<JsonValue> | null = null;
  private squadAction: MessageAction<Uint8Array> | null = null;
  private catalogAction: MessageAction<Uint8Array> | null = null;
  private selfPeerId: string | null = null;
  private stage: P2PConnectionStage = 'IDLE';
  private hostHelloTimer: ReturnType<typeof setTimeout> | null = null;
  private natWarningTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private readonly callbacks: P2PRoomCallbacks;

  constructor(callbacks: P2PRoomCallbacks) {
    this.callbacks = callbacks;
  }

  public getSelfPeerId(): string | null {
    return this.selfPeerId;
  }

  public getStage(): P2PConnectionStage {
    return this.stage;
  }

  public getPeerIds(): string[] {
    if (!this.room) return [];
    return Object.keys(this.room.getPeers());
  }

  private setStage(next: P2PConnectionStage): void {
    if (this.disposed || this.stage === next) return;
    this.stage = next;
    this.callbacks.onStageChange(next);
  }

  public async join(
    roomCode: string,
    isHost: boolean,
    turnConfig: TurnConfig | null,
  ): Promise<string> {
    this.disposed = false;
    this.setStage('CONNECTING_RELAY');

    const iceServers: RTCIceServer[] = [...DEFAULT_ICE_SERVERS];
    const parsedTurn = buildTurnConfig(turnConfig);
    const room = joinRoom(
      {
        appId: TRYSTERO_APP_ID,
        password: roomCode,
        maxUsers: MAX_PLAYERS,
        maxReceiveBytes: 48 * 1024 * 1024, // Up to 48 MB for FC 27 .squads binary
        relayConfig: {
          urls: [...TRYSTERO_RELAYS],
          warnOnRelayFailure: false,
        },
        rtcConfig: { iceServers },
        ...(parsedTurn ? { turnConfig: parsedTurn } : {}),
      },
      roomCode,
    );

    this.room = room;
    this.ctrlAction = room.makeAction<JsonValue>('opd-ctrl');
    this.squadAction = room.makeAction<Uint8Array>('opd-squad');
    this.catalogAction = room.makeAction<Uint8Array>('opd-catalog');

    this.ctrlAction.onMessage((raw, ctx) => {
      if (this.disposed) return;
      const parsed = p2pMessageSchema.safeParse(raw);
      if (!parsed.success) {
        return;
      }
      if (parsed.data.type === 'HOST_HELLO') {
        this.clearHostHelloTimer();
      }
      this.callbacks.onMessage(parsed.data, ctx.peerId);
    });

    this.squadAction.onReceiveProgress((progress, ctx) => {
      if (this.disposed) return;
      this.callbacks.onSquadReceiveProgress(ctx.peerId, Math.round(progress * 100));
    });

    this.squadAction.onMessage((data, ctx) => {
      if (this.disposed) return;
      const metaObj =
        ctx.metadata && typeof ctx.metadata === 'object' && !Array.isArray(ctx.metadata)
          ? (ctx.metadata as { sha256?: unknown; fileName?: unknown })
          : undefined;
      const meta = {
        sha256: typeof metaObj?.sha256 === 'string' ? metaObj.sha256 : undefined,
        fileName: typeof metaObj?.fileName === 'string' ? metaObj.fileName : undefined,
      };
      this.callbacks.onSquadBytes(data, ctx.peerId, meta);
    });

    this.catalogAction.onMessage((data, ctx) => {
      if (this.disposed) return;
      this.callbacks.onCatalogBytes(data, ctx.peerId);
    });

    room.onPeerJoin((ctx) => {
      if (this.disposed) return;
      this.clearNatTimer();
      this.setStage('CONNECTED');
      this.callbacks.onPeerJoin(ctx.peerId);
    });

    room.onPeerLeave((ctx) => {
      if (this.disposed) return;
      this.callbacks.onPeerLeave(ctx.peerId);
      if (isHost && this.getPeerIds().length === 0) {
        this.setStage('WAITING_PEERS');
      }
    });

    room.onError((err) => {
      if (this.disposed) return;
      if (err.code === 'room-full') {
        this.callbacks.onError('ROOM_FULL', err.message);
      } else if (err.code === 'relay-failed') {
        this.callbacks.onError('RELAY_FAILED', err.message);
      } else if (err.code === 'peer-connect-failed') {
        this.callbacks.onNatWarning();
        this.callbacks.onError('NAT_TIMEOUT', err.message);
      }
    });

    const self = await room.getSelf();
    this.selfPeerId = self.peerId;
    this.setStage(isHost ? 'WAITING_PEERS' : 'ESTABLISHING_WEBRTC');

    if (!isHost) {
      this.hostHelloTimer = setTimeout(() => {
        if (!this.disposed && this.getPeerIds().length === 0) {
          this.callbacks.onError('ROOM_NOT_FOUND_OR_HOST_OFFLINE');
        }
      }, NETWORK_TIMEOUTS.hostHelloMs);

      this.natWarningTimer = setTimeout(() => {
        if (!this.disposed && this.stage !== 'CONNECTED') {
          this.callbacks.onNatWarning();
        }
      }, NETWORK_TIMEOUTS.natWarningMs);
    }

    return self.peerId;
  }

  public markHostHelloReceived(): void {
    this.clearHostHelloTimer();
    this.clearNatTimer();
    this.setStage('CONNECTED');
  }

  public async sendMessage(msg: P2PMessage, targetPeerId?: string): Promise<void> {
    if (!this.ctrlAction || this.disposed) return;
    await this.ctrlAction.send(msg as unknown as JsonValue, targetPeerId ? { target: targetPeerId } : undefined);
  }

  public async sendCatalogBytes(bytes: Uint8Array, targetPeerId: string): Promise<void> {
    if (!this.catalogAction || this.disposed) return;
    await this.catalogAction.send(bytes, { target: targetPeerId });
  }

  public async sendSquadBytesWithRetry(
    bytes: Uint8Array,
    targetPeerId: string,
    fileName: string,
    sha256: string,
    onProgress?: (pct: number) => void,
  ): Promise<boolean> {
    if (!this.squadAction || this.disposed) return false;
    for (let attempt = 1; attempt <= NETWORK_TIMEOUTS.squadMaxRetries; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUTS.squadTransferMs);
        await this.squadAction.send(bytes, {
          target: targetPeerId,
          metadata: { fileName, sha256 },
          signal: controller.signal,
          onProgress: (p) => onProgress?.(Math.round(p * 100)),
        });
        clearTimeout(timer);
        return true;
      } catch {
        if (attempt >= NETWORK_TIMEOUTS.squadMaxRetries || this.disposed) {
          return false;
        }
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
    return false;
  }

  private clearHostHelloTimer(): void {
    if (this.hostHelloTimer) {
      clearTimeout(this.hostHelloTimer);
      this.hostHelloTimer = null;
    }
  }

  private clearNatTimer(): void {
    if (this.natWarningTimer) {
      clearTimeout(this.natWarningTimer);
      this.natWarningTimer = null;
    }
  }

  public async leave(): Promise<void> {
    this.disposed = true;
    this.clearHostHelloTimer();
    this.clearNatTimer();
    const r = this.room;
    this.room = null;
    this.ctrlAction = null;
    this.squadAction = null;
    this.catalogAction = null;
    this.selfPeerId = null;
    this.stage = 'IDLE';
    if (r) {
      await r.leave().catch(() => undefined);
    }
  }
}
