import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { EaFileSnapshot } from 'eafc-db-kit';
import { afterEach, describe, expect, it } from 'vitest';
import { crc32Mpeg2, serializeFc27SquadInPlace } from '../src/main/services/fc27BinaryWriter';
import { findLatestBaseSquadFile } from '../src/main/services/squadsPath';
import type { OpdFileRecord } from '../src/shared/types';

const TEST_GUID = new Uint8Array([
  0x60, 0x97, 0x14, 0x38, 0x15, 0xc4, 0x06, 0x49,
  0x87, 0x48, 0xf7, 0x72, 0xcf, 0xf6, 0xd3, 0x61,
]);

const EXPECTED_BNRY_CDS_HEADER = new Uint8Array([
  0x42, 0x4e, 0x52, 0x59, 0x00, 0x00, 0x00, 0x02,
  0x4c, 0x54, 0x4c, 0x45, 0x01, 0x01, 0x03, 0x00,
  0x00, 0x00, 0x63, 0x64, 0x73, 0x01, 0x00, 0x00,
  0x00, 0x00, 0x01, 0x03, 0x00, 0x00, 0x00, 0x63,
  0x64, 0x73,
]);

function buildSyntheticSave(options: {
  saveTypeMarker: 'SaveType_Online\0' | 'SaveType_Squads\0';
  inGameName: string;
  initialIsOnline: number;
  tail?: Uint8Array;
}): { bytes: Uint8Array; snapshot: EaFileSnapshot } {
  const dbOffset = 1178;
  const tableOffset = dbOffset + 28 + 8; // 1214 (1 table)
  const recordSize = 4;
  const fieldCount = 1;
  const recordsStart = tableOffset + 36 + fieldCount * 16;
  const tableEnd = recordsStart + recordSize + 4;
  const dbLength = tableEnd - dbOffset;
  const tailLen = options.tail?.byteLength ?? 0;
  const totalLen = tableEnd + tailLen;

  const bytes = new Uint8Array(totalLen);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // FBCHUNKS v1 header
  for (let i = 0; i < 8; i++) bytes[i] = 'FBCHUNKS'.charCodeAt(i);
  view.setUint16(8, 1, true);
  view.setUint32(10, 1108, true);
  view.setUint32(14, totalLen - 1126, true);
  for (let i = 0; i < options.inGameName.length; i++) {
    bytes[18 + i] = options.inGameName.charCodeAt(i);
  }
  bytes[18 + options.inGameName.length] = 0;
  // Non-zero filler right after NUL (mirrors real SquadOnline layout)
  if (18 + options.inGameName.length + 1 < 82) {
    bytes[18 + options.inGameName.length + 1] = 0x51;
    bytes[18 + options.inGameName.length + 2] = 0xc7;
  }
  bytes.set(TEST_GUID, 82);

  // SaveType marker at 1126..1142 + non-zero stale hash at 1142..1150
  for (let i = 0; i < options.saveTypeMarker.length; i++) {
    bytes[1126 + i] = options.saveTypeMarker.charCodeAt(i);
  }
  bytes.fill(0xab, 1142, 1150);
  view.setUint32(1150, 1, true);
  bytes.set(TEST_GUID, 1154);
  view.setUint32(dbOffset - 4, totalLen - dbOffset, true);

  // Minimal DB header + 1-table directory (`DbIl` / `version`)
  bytes.set([0x44, 0x42, 0x00, 0x08], dbOffset);
  view.setUint32(dbOffset + 8, dbLength, true);
  view.setUint32(dbOffset + 16, 1, true);
  view.setUint32(dbOffset + 20, crc32Mpeg2(bytes.subarray(dbOffset, dbOffset + 20)), true);
  for (let i = 0; i < 4; i++) bytes[dbOffset + 24 + i] = 'DbIl'.charCodeAt(i);
  view.setUint32(dbOffset + 28, 0, true);
  const dirEnd = dbOffset + 24 + 8;
  view.setUint32(dirEnd, crc32Mpeg2(bytes.subarray(dbOffset + 24, dirEnd)), true);

  // Table header & 1 record
  view.setUint32(tableOffset + 4, recordSize, true);
  view.setUint32(tableOffset + 12, 0, true);
  view.setUint16(tableOffset + 16, 1, true);
  view.setUint16(tableOffset + 18, 1, true);
  view.setUint16(tableOffset + 20, 0, true);
  view.setUint8(tableOffset + 24, fieldCount);
  view.setUint32(tableOffset + 32, crc32Mpeg2(bytes.subarray(tableOffset, tableOffset + 32)), true);
  bytes[recordsStart] = options.initialIsOnline & 1;
  view.setUint32(tableEnd - 4, crc32Mpeg2(bytes.subarray(tableOffset + 36, tableEnd - 4)), true);

  if (options.tail) {
    bytes.set(options.tail, tableEnd);
  }

  const snapshot = {
    formatVersion: 1,
    source: { fileName: 'test', byteLength: bytes.byteLength, kind: 'squad' },
    container: 'ea-save',
    inGameName: options.inGameName,
    metadataComplete: true,
    warnings: [],
    databases: [
      {
        index: 0,
        offset: dbOffset,
        endianness: 'little',
        tableCount: 1,
        tables: [
          {
            name: 'version',
            shortName: 'DbIl',
            offset: tableOffset,
            recordSize,
            capacity: 1,
            writtenRecords: 1,
            cancelledRecords: 0,
            compressedStringLength: 0,
            metadataComplete: true,
            fields: [
              {
                shortName: 'RxIJ',
                name: 'isonline',
                type: 'integer',
                typeCode: 3,
                bitOffset: 0,
                depth: 1,
                rangeLow: 0,
                rangeHigh: 1,
              },
            ],
            records: [{ isonline: 0 }],
          },
        ],
      },
    ],
  } as unknown as EaFileSnapshot;

  return { bytes, snapshot };
}

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + len));
}

describe('findLatestBaseSquadFile', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    }
  });

  async function makeTempSettings(files: { name: string; mtimeSec: number }[]): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'opd-squad-path-'));
    tempDirs.push(dir);
    for (const f of files) {
      const full = path.join(dir, f.name);
      await fs.writeFile(full, 'x');
      const d = new Date(f.mtimeSec * 1000);
      await fs.utimes(full, d, d);
    }
    return dir;
  }

  it('prefers newest SquadOnline* over newer Squads* files and ignores non-base entries', async () => {
    const registered: OpdFileRecord[] = [
      {
        fileName: 'Squads20261230190000123',
        displayName: 'OPD_02',
        directory: 'C:/settings',
        byteLength: 100,
        sha256: 'a'.repeat(64),
        createdAt: '2026-12-30T19:00:00.000Z',
        sessionId: 's1',
      },
    ];
    const dir = await makeTempSettings([
      { name: 'SquadOnline20261210000000000', mtimeSec: 1000 },
      { name: 'SquadOnline20261218000000000', mtimeSec: 2000 },
      { name: 'Squads20261230174447482', mtimeSec: 9000 },
      { name: 'Squads20261230190000123', mtimeSec: 9500 },
      { name: 'Squads_OPD_01', mtimeSec: 9900 },
      { name: 'SquadOnline20261230999999999.tmp', mtimeSec: 9950 },
      { name: 'SquadOnline20261230999999998.bak', mtimeSec: 9960 },
      { name: 'CustomOnline20261230202859256', mtimeSec: 9970 },
      { name: 'FutSquads20261127181001417', mtimeSec: 9980 },
      { name: 'Settings20261230221320645', mtimeSec: 9990 },
    ]);

    const picked = await findLatestBaseSquadFile(dir, registered);
    expect(picked ? path.basename(picked.path) : null).toBe('SquadOnline20261218000000000');
  });

  it('falls back to newest native Squads* when no SquadOnline* exists', async () => {
    const dir = await makeTempSettings([
      { name: 'Squads20261201000000000', mtimeSec: 1000 },
      { name: 'Squads20261230174447482', mtimeSec: 2500 },
      { name: 'Squads_OPD_01', mtimeSec: 5000 },
      { name: 'CustomOnline20261230202859256', mtimeSec: 6000 },
      { name: 'FutSquads20261127181001417', mtimeSec: 7000 },
      { name: 'Settings20261230221320645', mtimeSec: 8000 },
    ]);

    const picked = await findLatestBaseSquadFile(dir, []);
    expect(picked ? path.basename(picked.path) : null).toBe('Squads20261230174447482');
  });
});

describe('serializeFc27SquadInPlace SaveType_Online conversion', () => {
  it('converts SaveType_Online to SaveType_Squads, appends 45985-byte BNRY tail, updates lengths, and preserves GUID', () => {
    const { bytes, snapshot } = buildSyntheticSave({
      saveTypeMarker: 'SaveType_Online\0',
      inGameName: 'Onl',
      initialIsOnline: 1,
    });

    const out = serializeFc27SquadInPlace(bytes, { ...snapshot, inGameName: 'OPD_01' });
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

    expect(out.byteLength).toBe(bytes.byteLength + 45985);
    expect(view.getUint32(14, true)).toBe(out.byteLength - 1126);
    expect(view.getUint32(1174, true)).toBe(out.byteLength - 1178);
    expect(readAscii(out, 1126, 16)).toBe('SaveType_Squads\0');
    expect([...out.subarray(1142, 1150)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(readAscii(out, 18, 7)).toBe('OPD_01\0');
    expect(out.subarray(82, 98)).toEqual(TEST_GUID);

    const tail = out.subarray(bytes.byteLength);
    expect(tail.byteLength).toBe(45985);
    expect(tail.subarray(0, 34)).toEqual(EXPECTED_BNRY_CDS_HEADER);
    expect(tail.subarray(34).every((b) => b === 0)).toBe(true);

    // Verify table CRCs and DB header/dir CRCs after patching isonline=0
    const dbOffset = 1178;
    const tableOffset = dbOffset + 28 + 8;
    const tableEnd = tableOffset + 36 + 16 + 4 + 4;
    expect(view.getUint32(dbOffset + 20, true)).toBe(crc32Mpeg2(out.subarray(dbOffset, dbOffset + 20)));
    expect(view.getUint32(dbOffset + 32, true)).toBe(crc32Mpeg2(out.subarray(dbOffset + 24, dbOffset + 32)));
    expect(view.getUint32(tableOffset + 32, true)).toBe(crc32Mpeg2(out.subarray(tableOffset, tableOffset + 32)));
    expect(view.getUint32(tableEnd - 4, true)).toBe(crc32Mpeg2(out.subarray(tableOffset + 36, tableEnd - 4)));
    expect(out[tableOffset + 36 + 16]).toBe(0);
  });

  it('keeps length and tail untouched for native SaveType_Squads saves that already have a tail', () => {
    const existingTail = new Uint8Array(45985);
    existingTail.set(EXPECTED_BNRY_CDS_HEADER, 0);
    existingTail[100] = 0x42;

    const { bytes, snapshot } = buildSyntheticSave({
      saveTypeMarker: 'SaveType_Squads\0',
      inGameName: 'BASE1',
      initialIsOnline: 0,
      tail: existingTail,
    });

    const out = serializeFc27SquadInPlace(bytes, { ...snapshot, inGameName: 'OPD_02' });
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

    expect(out.byteLength).toBe(bytes.byteLength);
    expect(view.getUint32(14, true)).toBe(out.byteLength - 1126);
    expect(view.getUint32(1174, true)).toBe(out.byteLength - 1178);
    expect(readAscii(out, 1126, 16)).toBe('SaveType_Squads\0');
    expect([...out.subarray(1142, 1150)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(out.subarray(82, 98)).toEqual(TEST_GUID);
    expect(out.subarray(out.byteLength - 45985)).toEqual(existingTail);
  });
});
