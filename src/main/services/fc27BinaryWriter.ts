import type { EaDatabase, EaField, EaFileSnapshot, EaRecord, EaTable } from 'eafc-db-kit';

const CRC32_MPEG2_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i << 24;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 0x80000000) !== 0 ? ((crc << 1) ^ 0x04c11db7) >>> 0 : (crc << 1) >>> 0;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder('utf-8');
const DB_MAGIC = [0x44, 0x42, 0x00, 0x08] as const;
const SAVE_TYPE_SQUADS_MARKER = 'SaveType_Squads\0';
const SAVE_TYPE_ONLINE_MARKER = 'SaveType_Online\0';
const STALE_HASH_LENGTH = 8;
const IN_GAME_NAME_OFFSET = 18;
const FBCHUNKS_RESERVED_START = 82;
const DATA_SIZE_OFFSET = 14;
const DATA_SIZE_DIFF = 1126;
const EMPTY_BNRY_CDS_TAIL_LENGTH = 45985;
const EMPTY_BNRY_CDS_HEADER = new Uint8Array([
  0x42, 0x4e, 0x52, 0x59, 0x00, 0x00, 0x00, 0x02,
  0x4c, 0x54, 0x4c, 0x45, 0x01, 0x01, 0x03, 0x00,
  0x00, 0x00, 0x63, 0x64, 0x73, 0x01, 0x00, 0x00,
  0x00, 0x00, 0x01, 0x03, 0x00, 0x00, 0x00, 0x63,
  0x64, 0x73,
]);

export interface SerializeInPlaceOptions {
  /** Optional explicit set of table names (long names) modified by the caller. */
  readonly modifiedTables?: ReadonlySet<string>;
}

/**
 * CRC-32/MPEG-2 (polynomial 0x04C11DB7, init 0xFFFFFFFF, no reflection, no final XOR).
 */
export function crc32Mpeg2(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i++) {
    const byte = bytes[i] ?? 0;
    crc = ((crc << 8) ^ (CRC32_MPEG2_TABLE[((crc >>> 24) ^ byte) & 0xff] ?? 0)) >>> 0;
  }
  return crc >>> 0;
}

interface TableSpan {
  readonly index: number;
  readonly shortName: string;
  readonly offset: number;
  readonly end: number;
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[start + i] ?? 0);
  }
  return out;
}

function indexOfLatin1(haystack: Uint8Array, needle: string, start: number, end: number): number {
  const limit = end - needle.length;
  for (let i = start; i <= limit; i++) {
    let matched = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle.charCodeAt(j)) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

function readIntegerBits(
  bytes: Uint8Array,
  recordOffset: number,
  bitOffset: number,
  depth: number,
  rangeLow: number,
  little: boolean,
): number {
  let raw = 0;
  for (let i = 0; i < depth; i++) {
    const bit = bitOffset + i;
    const byteVal = bytes[recordOffset + Math.floor(bit / 8)] ?? 0;
    const shift = little ? bit % 8 : 7 - (bit % 8);
    const digit = (byteVal >>> shift) & 1;
    raw = little ? raw + digit * 2 ** i : raw * 2 + digit;
  }
  return (raw + rangeLow) | 0;
}

function writeIntegerBits(
  bytes: Uint8Array,
  recordOffset: number,
  bitOffset: number,
  depth: number,
  value: number,
  rangeLow: number,
  little: boolean,
): void {
  if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) {
    throw new Error(`Integer field value out of Int32 bounds: ${String(value)}`);
  }
  const raw = (value - rangeLow) >>> 0;
  const maxExclusive = 2 ** depth;
  if (raw >= maxExclusive) {
    throw new Error(
      `Integer value ${value} (raw ${raw}, rangeLow ${rangeLow}) does not fit in ${depth}-bit field.`,
    );
  }
  for (let i = 0; i < depth; i++) {
    const bit = bitOffset + i;
    const byteIndex = recordOffset + Math.floor(bit / 8);
    const shift = little ? bit % 8 : 7 - (bit % 8);
    const digit = (raw >>> (little ? i : depth - 1 - i)) & 1;
    const current = bytes[byteIndex] ?? 0;
    bytes[byteIndex] = (current & ~(1 << shift)) | (digit << shift);
  }
}

function readFixedString(bytes: Uint8Array, offset: number, width: number): string {
  const slice = bytes.subarray(offset, offset + width);
  const zero = slice.indexOf(0);
  const trimmed = zero === -1 ? slice : slice.subarray(0, zero);
  return TEXT_DECODER.decode(trimmed);
}

function writeFixedString(bytes: Uint8Array, offset: number, width: number, value: string): void {
  if (value.includes('\0')) {
    throw new Error('Fixed string must not contain embedded null bytes.');
  }
  const encoded = TEXT_ENCODER.encode(value);
  if (encoded.byteLength > width) {
    throw new Error(`Fixed string "${value}" (${encoded.byteLength}B) exceeds field width ${width}B.`);
  }
  bytes.fill(0, offset, offset + width);
  bytes.set(encoded, offset);
}

function hasFieldChanged(
  bytes: Uint8Array,
  view: DataView,
  recordOffset: number,
  field: EaField,
  value: EaRecord[string],
  little: boolean,
): boolean {
  const bytePos = recordOffset + Math.floor(field.bitOffset / 8);
  if (field.type === 'integer') {
    if (typeof value !== 'number') {
      throw new Error(`Field "${field.name}" expects a number, got ${typeof value}.`);
    }
    const current = readIntegerBits(bytes, recordOffset, field.bitOffset, field.depth, field.rangeLow ?? 0, little);
    return current !== (value | 0);
  }
  if (field.type === 'float') {
    if (value === null) {
      return Number.isFinite(view.getFloat32(bytePos, little));
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
      throw new Error(`Field "${field.name}" expects a finite float32 value.`);
    }
    return !Object.is(view.getFloat32(bytePos, little), Math.fround(value));
  }
  if (field.type === 'string') {
    if (typeof value !== 'string') {
      throw new Error(`Field "${field.name}" expects a string, got ${typeof value}.`);
    }
    return readFixedString(bytes, bytePos, field.depth / 8) !== value;
  }
  // Compressed strings cannot be detected without decoding Huffman; skip comparison unless caller flagged.
  return false;
}

function writeFieldValue(
  bytes: Uint8Array,
  view: DataView,
  recordOffset: number,
  field: EaField,
  value: EaRecord[string],
  little: boolean,
): void {
  const bytePos = recordOffset + Math.floor(field.bitOffset / 8);
  if (field.type === 'integer') {
    if (typeof value !== 'number') {
      throw new Error(`Field "${field.name}" expects a number, got ${typeof value}.`);
    }
    writeIntegerBits(bytes, recordOffset, field.bitOffset, field.depth, value, field.rangeLow ?? 0, little);
    return;
  }
  if (field.type === 'float') {
    if (value === null) {
      if (Number.isFinite(view.getFloat32(bytePos, little))) {
        throw new Error(`Cannot assign null to previously finite float field "${field.name}".`);
      }
      return;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
      throw new Error(`Field "${field.name}" expects a finite float32 value.`);
    }
    view.setFloat32(bytePos, value, little);
    return;
  }
  if (field.type === 'string') {
    if (typeof value !== 'string') {
      throw new Error(`Field "${field.name}" expects a string, got ${typeof value}.`);
    }
    writeFixedString(bytes, bytePos, field.depth / 8, value);
    return;
  }
  throw new Error(`In-place modification of compressed string field "${field.name}" is not supported.`);
}

function buildTableSpans(bytes: Uint8Array, view: DataView, db: EaDatabase): TableSpan[] {
  const little = db.endianness === 'little';
  const dbOffset = db.offset;
  const dbLength = view.getUint32(dbOffset + 8, little);
  const tableCount = view.getUint32(dbOffset + 16, little);
  if (tableCount !== db.tableCount) {
    throw new Error(`Database tableCount mismatch: header=${tableCount}, snapshot=${db.tableCount}.`);
  }
  const dirBase = dbOffset + 28 + tableCount * 8;
  const raw = Array.from({ length: tableCount }, (_, index) => ({
    index,
    shortName: readAscii(bytes, dbOffset + 24 + index * 8, 4),
    offset: dirBase + view.getUint32(dbOffset + 28 + index * 8, little),
  })).sort((a, b) => a.offset - b.offset);

  const dbEnd = dbOffset + dbLength;
  return raw.map((entry, idx) => ({
    index: entry.index,
    shortName: entry.shortName,
    offset: entry.offset,
    end: idx === raw.length - 1 ? dbEnd : (raw[idx + 1]?.offset ?? dbEnd),
  }));
}

function patchTableInPlace(
  out: Uint8Array,
  view: DataView,
  table: EaTable,
  span: TableSpan,
  little: boolean,
  forceWrite: boolean,
): boolean {
  const tOff = span.offset;
  const tEnd = span.end;
  const recordSize = view.getUint32(tOff + 4, little);
  const compressedStringLen = view.getUint32(tOff + 12, little);
  const capacity = view.getUint16(tOff + 16, little);
  const originalWritten = view.getUint16(tOff + 18, little);
  const originalCancelled = view.getUint16(tOff + 20, little);
  const fieldCount = view.getUint8(tOff + 24);

  if (fieldCount !== table.fields.length || recordSize !== table.recordSize || capacity !== table.capacity) {
    throw new Error(`Table schema mismatch for "${table.name}" (${table.shortName}).`);
  }
  if (table.records.length > capacity) {
    throw new Error(`Table "${table.name}" record count ${table.records.length} exceeds capacity ${capacity}.`);
  }
  if (originalCancelled !== 0) {
    throw new Error(`Table "${table.name}" contains ${originalCancelled} cancelled records; in-place write requires 0.`);
  }

  const recordsStart = tOff + 36 + fieldCount * 16;
  const hasCompressedFields = table.fields.some(
    (f) => f.type === 'short-compressed-string' || f.type === 'long-compressed-string',
  );
  if (forceWrite && (compressedStringLen > 0 || hasCompressedFields)) {
    throw new Error(`Table "${table.name}" has compressed strings and cannot be rewritten in-place.`);
  }

  let changed = forceWrite || table.records.length !== originalWritten;
  if (!changed) {
    for (let row = 0; row < table.records.length; row++) {
      const record = table.records[row];
      if (!record) continue;
      const recOff = recordsStart + row * recordSize;
      for (const field of table.fields) {
        const val = record[field.name];
        if (val === undefined) {
          throw new Error(`Missing field "${field.name}" in table "${table.name}" row ${row}.`);
        }
        if (hasFieldChanged(out, view, recOff, field, val, little)) {
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  if (!changed) return false;

  if (compressedStringLen > 0 || hasCompressedFields) {
    throw new Error(`Table "${table.name}" has compressed strings and cannot be modified in-place.`);
  }

  // Write every row strictly in-place, overlaying ONLY declared fields so padding bits remain intact.
  for (let row = 0; row < table.records.length; row++) {
    const record = table.records[row];
    if (!record) continue;
    const recOff = recordsStart + row * recordSize;
    if (row >= originalWritten) {
      out.fill(0, recOff, recOff + recordSize);
    }
    for (const field of table.fields) {
      const value = record[field.name];
      if (value === undefined) {
        throw new Error(`Missing field "${field.name}" in table "${table.name}" row ${row}.`);
      }
      writeFieldValue(out, view, recOff, field, value, little);
    }
    const lastByte = out[recOff + recordSize - 1] ?? 0;
    if ((lastByte & 0x80) !== 0) {
      throw new Error(`Table "${table.name}" row ${row} sets cancellation flag bit 0x80.`);
    }
  }

  // Zero only vacated rows between new writtenRecords and originalWritten (NEVER shrink capacity!).
  if (table.records.length < originalWritten) {
    const vacateStart = recordsStart + table.records.length * recordSize;
    const vacateEnd = recordsStart + originalWritten * recordSize;
    out.fill(0, vacateStart, vacateEnd);
  }

  // Update writtenRecords & cancelledRecords; capacity, compressedStringLen, and 0x100 index trailers stay untouched!
  view.setUint16(tOff + 18, table.records.length, little);
  view.setUint16(tOff + 20, 0, little);

  // Recalculate table header CRC (bytes 0..32) and table body CRC (bytes 36..end-4, covering full capacity + trailer!)
  view.setUint32(tOff + 32, crc32Mpeg2(out.subarray(tOff, tOff + 32)), little);
  view.setUint32(tEnd - 4, crc32Mpeg2(out.subarray(tOff + 36, tEnd - 4)), little);
  return true;
}

function readOriginalInGameName(bytes: Uint8Array, dbOffset: number): string | null {
  const boundary = Math.min(FBCHUNKS_RESERVED_START, dbOffset);
  const zero = bytes.indexOf(0, IN_GAME_NAME_OFFSET);
  if (zero < 0 || zero >= boundary) return null;
  let name = '';
  for (let i = IN_GAME_NAME_OFFSET; i < zero; i++) {
    name += String.fromCharCode(bytes[i] ?? 0);
  }
  return name;
}

/**
 * Capacity-preserving FC 27 FBCHUNKS in-place serializer.
 *
 * Unlike eafc-db-kit@1.1.0's compacting writer (which shrinks tables to
 * `writtenRecords`, drops 0x100 primary-key trailers, shifts offsets, and
 * zeroes legacy header bytes 118/218/1150..1158), this writer:
 * 1. Keeps ALL table offsets, full `capacity * recordSize` allocations, and
 *    `0x100` primary-key index trailers (`sfEQ`, `OMpg`, `EXJD`) byte-identical.
 * 2. Recomputes CRC-32/MPEG-2 for modified tables and the DB header/directory.
 * 3. Updates `inGameName` safely inside [18..82) (protecting the 16-byte GUID at [82..98]).
 * 4. If converting from `SaveType_Online\0`, rewrites the marker to `SaveType_Squads\0`,
 *    appends the 45,985-byte empty `BNRY` `cds` tail when absent, and updates
 *    PayloadSize at `db.offset - 4` (1174) to `totalLength - db.offset`.
 * 5. Zeros ONLY the 8 stale hash bytes right after the SaveType marker (1142..1150)
 *    and sets `DataSize` at offset 14 to `totalLength - 1126`.
 */
export function serializeFc27SquadInPlace(
  sourceBytes: Uint8Array,
  file: EaFileSnapshot,
  options: SerializeInPlaceOptions = {},
): Uint8Array {
  if (file.container !== 'ea-save') {
    throw new Error('serializeFc27SquadInPlace requires an ea-save FBCHUNKS container.');
  }
  if (sourceBytes.byteLength !== file.source.byteLength) {
    throw new Error(
      `Source byte length mismatch: buffer=${sourceBytes.byteLength}, snapshot=${file.source.byteLength}.`,
    );
  }
  const magic = readAscii(sourceBytes, 0, 8);
  if (magic !== 'FBCHUNKS') {
    throw new Error(`Unsupported save container magic: "${magic}" (expected "FBCHUNKS").`);
  }
  const db = file.databases[0];
  if (!db) {
    throw new Error('Database index 0 not found in snapshot.');
  }
  for (let i = 0; i < DB_MAGIC.length; i++) {
    if (sourceBytes[db.offset + i] !== DB_MAGIC[i]) {
      throw new Error(`DB signature missing at offset ${db.offset}.`);
    }
  }

  const little = db.endianness === 'little';
  const sourceView = new DataView(sourceBytes.buffer, sourceBytes.byteOffset, sourceBytes.byteLength);
  const dbLength = sourceView.getUint32(db.offset + 8, little);
  const dbEnd = db.offset + dbLength;

  let markerPos = indexOfLatin1(sourceBytes, SAVE_TYPE_SQUADS_MARKER, 0, db.offset);
  let convertedFromOnline = false;
  if (markerPos < 0) {
    markerPos = indexOfLatin1(sourceBytes, SAVE_TYPE_ONLINE_MARKER, 0, db.offset);
    if (markerPos < 0) {
      throw new Error('SaveType_Squads or SaveType_Online marker not found inside FBCHUNKS header.');
    }
    convertedFromOnline = true;
  }

  const needsBnryTail = convertedFromOnline && sourceBytes.byteLength === dbEnd;
  let out: Uint8Array;
  if (needsBnryTail) {
    out = new Uint8Array(sourceBytes.byteLength + EMPTY_BNRY_CDS_TAIL_LENGTH);
    out.set(sourceBytes, 0);
    out.set(EMPTY_BNRY_CDS_HEADER, sourceBytes.byteLength);
  } else {
    out = Uint8Array.from(sourceBytes);
  }

  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const spans = buildTableSpans(out, view, db);
  const spanByShort = new Map<string, TableSpan>(spans.map((s) => [s.shortName, s]));

  let dbChanged = false;
  for (const table of db.tables) {
    const span = spanByShort.get(table.shortName);
    if (!span) {
      throw new Error(`Table "${table.name}" (${table.shortName}) not found in DB directory.`);
    }
    const force = options.modifiedTables?.has(table.name) ?? false;
    if (patchTableInPlace(out, view, table, span, little, force)) {
      dbChanged = true;
    }
  }

  if (dbChanged) {
    const dirEnd = db.offset + 24 + db.tableCount * 8;
    view.setUint32(db.offset + 20, crc32Mpeg2(out.subarray(db.offset, db.offset + 20)), little);
    view.setUint32(dirEnd, crc32Mpeg2(out.subarray(db.offset + 24, dirEnd)), little);
  }

  const origName = readOriginalInGameName(sourceBytes, db.offset);
  let headerChanged = false;
  if (file.inGameName !== null && file.inGameName !== origName) {
    if (file.inGameName.includes('\0')) {
      throw new Error('inGameName must not contain null characters.');
    }
    const boundary = Math.min(FBCHUNKS_RESERVED_START, db.offset);
    if (file.inGameName.length >= boundary - IN_GAME_NAME_OFFSET) {
      throw new Error(
        `inGameName "${file.inGameName}" exceeds slot capacity (${boundary - IN_GAME_NAME_OFFSET - 1} chars).`,
      );
    }
    for (let i = 0; i < file.inGameName.length; i++) {
      if (file.inGameName.charCodeAt(i) > 255) {
        throw new Error('inGameName must contain only Latin-1 characters.');
      }
    }
    const nameZero = sourceBytes.indexOf(0, IN_GAME_NAME_OFFSET);
    let allocEnd = IN_GAME_NAME_OFFSET;
    if (nameZero >= IN_GAME_NAME_OFFSET && nameZero < boundary) {
      allocEnd = nameZero + 1;
      while (allocEnd < boundary && sourceBytes[allocEnd] === 0) {
        allocEnd++;
      }
    }
    const writeEnd = Math.max(allocEnd, IN_GAME_NAME_OFFSET + file.inGameName.length + 1);
    if (writeEnd > boundary) {
      throw new Error('inGameName write range overlaps reserved FBCHUNKS header area.');
    }
    out.fill(0, IN_GAME_NAME_OFFSET, writeEnd);
    for (let i = 0; i < file.inGameName.length; i++) {
      out[IN_GAME_NAME_OFFSET + i] = file.inGameName.charCodeAt(i);
    }
    headerChanged = true;
  }

  if (dbChanged || headerChanged || convertedFromOnline) {
    const staleStart = markerPos + SAVE_TYPE_SQUADS_MARKER.length;
    const staleEnd = staleStart + STALE_HASH_LENGTH;
    if (staleEnd > db.offset) {
      throw new Error('SaveType stale hash range overlaps DB offset.');
    }
    if (convertedFromOnline) {
      for (let i = 0; i < SAVE_TYPE_SQUADS_MARKER.length; i++) {
        out[markerPos + i] = SAVE_TYPE_SQUADS_MARKER.charCodeAt(i);
      }
    }
    out.fill(0, staleStart, staleEnd);
    view.setUint32(DATA_SIZE_OFFSET, out.byteLength - DATA_SIZE_DIFF, true);
    if (needsBnryTail && db.offset >= 4) {
      const expectedPayloadSize = sourceBytes.byteLength - db.offset;
      const actualPayloadSize = sourceView.getUint32(db.offset - 4, true);
      if (actualPayloadSize !== expectedPayloadSize) {
        throw new Error(
          `Unexpected PayloadSize before DB offset: actual=${actualPayloadSize}, expected=${expectedPayloadSize}.`,
        );
      }
      view.setUint32(db.offset - 4, out.byteLength - db.offset, true);
    }
  }

  return out;
}
