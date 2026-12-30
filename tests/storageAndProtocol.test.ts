import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { UserDataStorage } from '../src/main/services/storage';
import { p2pMessageSchema } from '../src/shared/schemas';
import { createEmptyRoster } from '../src/shared/draftEngine';
import type { CatalogPayload, RoomState } from '../src/shared/types';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'opd-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('UserDataStorage recovery & catalog cache', () => {
  it('backs up corrupt JSON files, emits notice, and returns safe defaults', async () => {
    const dir = await makeTempDir();
    const storage = new UserDataStorage(dir);
    await fs.writeFile(storage.historyPath(), '{not valid json!!!', 'utf8');

    const loaded = await storage.loadHistory();
    expect(loaded).toEqual({ schemaVersion: 1, entries: [] });

    const notices = storage.drainCorruptNotices();
    expect(notices).toHaveLength(1);
    expect(notices[0]?.fileName).toBe('history.json');

    const files = await fs.readdir(dir);
    expect(files.some((f) => f.startsWith('history.json.corrupt-') && f.endsWith('.bak'))).toBe(true);
  });

  it('matches catalog cache strictly by baseFileSha256 and schemaVersion', async () => {
    const dir = await makeTempDir();
    const storage = new UserDataStorage(dir);
    const sample: CatalogPayload = {
      schemaVersion: 1,
      baseFileName: 'Squads20261230174447482',
      baseFilePath: 'C:/FC27/Squads20261230174447482',
      baseFileSha256: 'a'.repeat(64),
      baseFileByteLength: 1024,
      extractedAt: new Date().toISOString(),
      players: [],
      clubs: [],
      leagues: [],
      managers: [],
    };
    await storage.saveCatalogCache(sample);

    const hit = await storage.loadCatalogCache('a'.repeat(64), 1);
    expect(hit).not.toBeNull();
    expect(hit?.baseFileName).toBe('Squads20261230174447482');

    expect(await storage.loadCatalogCache('b'.repeat(64), 1)).toBeNull();
    expect(await storage.loadCatalogCache('a'.repeat(64), 2)).toBeNull();
  });
});

describe('p2pMessageSchema validation', () => {
  it('validates HOST_HELLO, CLIENT_HELLO, and manual host handover messages', () => {
    const hostHello = p2pMessageSchema.safeParse({
      type: 'HOST_HELLO',
      hostPeerId: 'peer-1',
      hostParticipantId: '11111111-1111-4111-8111-111111111111',
      roomCode: 'OPD-K7M2',
      stateVersion: 1,
      protocolVersion: 1,
      appVersion: '0.1.0',
    });
    expect(hostHello.success).toBe(true);

    const clientHello = p2pMessageSchema.safeParse({
      type: 'CLIENT_HELLO',
      playerToken: '22222222-2222-4222-8222-222222222222',
      name: 'Onur',
      remoteOnly: false,
      hasBaseSquad: true,
      baseFileSha256: 'a'.repeat(64),
      protocolVersion: 1,
      appVersion: '0.1.0',
    });
    expect(clientHello.success).toBe(true);

    const sampleState: RoomState = {
      sessionId: 'sess-1',
      roomCode: 'OPD-K7M2',
      playMode: 'ONLINE',
      phase: 'LOBBY',
      stateVersion: 2,
      hostParticipantId: '11111111-1111-4111-8111-111111111111',
      settings: {
        gameMode: 'TOURNAMENT',
        enableThirdPlace: true,
        liveDraftFeed: true,
        enablePesTrade: true,
        tradeLockCount: 1,
        tradeRoundCount: 1,
        funMultiplier: 'NONE',
      },
      baseFileSha256: 'a'.repeat(64),
      baseFileName: 'Squads20261230174447482',
      participants: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          peerId: 'peer-1',
          name: 'Host',
          isHost: true,
          connected: true,
          remoteOnly: false,
          hasBaseSquad: true,
          clubId: 325,
          joinedOrder: 0,
          roster: createEmptyRoster(),
          pickedCount: 0,
          syncStatus: 'PENDING',
          syncProgress: 0,
          activeOffer: null,
        },
      ],
      liveFeed: [],
      trade: null,
      syncMeta: null,
      tournament: null,
      exportedFileName: null,
      seed: 42,
      updatedAt: Date.now(),
    };

    expect(
      p2pMessageSchema.safeParse({
        type: 'HOST_HANDOVER_SNAPSHOT',
        handoverId: 'h-1',
        state: sampleState,
        permanentPickedIds: [231747],
        reservedByParticipant: { p1: [190042] },
      }).success,
    ).toBe(true);

    expect(
      p2pMessageSchema.safeParse({
        type: 'HOST_HANDOVER_ACK',
        handoverId: 'h-1',
        accepted: true,
      }).success,
    ).toBe(true);

    expect(
      p2pMessageSchema.safeParse({
        type: 'HOST_TRANSFERRED',
        newHostPeerId: 'peer-2',
        newHostParticipantId: '22222222-2222-4222-8222-222222222222',
        stateVersion: 3,
      }).success,
    ).toBe(true);

    expect(
      p2pMessageSchema.safeParse({
        type: 'SUBMIT_BLIND_TRADE',
        submission: {
          protectedPlayerIds: [100],
          targetParticipantId: '22222222-2222-4222-8222-222222222222',
          targetPlayerId: 200,
          unwantedPlayerId: 122,
        },
      }).success,
    ).toBe(true);

    expect(p2pMessageSchema.safeParse({ type: 'ADVANCE_TRADE_REVEAL' }).success).toBe(true);

    // Rejects invalid room message
    expect(p2pMessageSchema.safeParse({ type: 'CLIENT_HELLO', name: 'bad' }).success).toBe(false);
  });
});
