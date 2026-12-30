import fs from 'node:fs/promises';
import path from 'node:path';
import { isCleanableOpdFile } from '../../shared/cleanMatcher';
import type { CleanResultItem, CleanableFileInfo, OpdErrorCode } from '../../shared/types';
import { logger } from './logger';
import type { UserDataStorage } from './storage';

export async function listCleanableOpdSquads(
  settingsDir: string,
  storage: UserDataStorage,
  activeSessionFileName: string | null,
): Promise<CleanableFileInfo[]> {
  const registry = await storage.loadRegistry();
  const regSet = new Set(registry.map((r) => r.fileName));
  const out: CleanableFileInfo[] = [];

  try {
    const entries = await fs.readdir(settingsDir);
    for (const name of entries) {
      if (!isCleanableOpdFile(name, registry)) continue;
      const full = path.join(settingsDir, name);
      try {
        const st = await fs.stat(full);
        if (!st.isFile()) continue;
        out.push({
          fileName: name,
          byteLength: st.size,
          modifiedAt: st.mtime.toISOString(),
          isActiveSession: activeSessionFileName === name,
          registered: regSet.has(name),
        });
      } catch {
        // skip unreadable entry
      }
    }
  } catch (err) {
    logger.warn('Failed listing cleanable OPD squads', err);
  }

  return out.sort((a, b) => a.fileName.localeCompare(b.fileName));
}

export async function cleanOpdSquads(
  settingsDir: string,
  fileNames: readonly string[],
  storage: UserDataStorage,
): Promise<CleanResultItem[]> {
  const registry = await storage.loadRegistry();
  const results: CleanResultItem[] = [];
  const deletedNames: string[] = [];

  for (const name of fileNames) {
    // Re-validate strictly inside main process — never trust renderer paths!
    if (name.includes('/') || name.includes('\\') || name.includes('..') || !isCleanableOpdFile(name, registry)) {
      results.push({
        fileName: name,
        deleted: false,
        errorCode: 'INVALID_STATE',
        message: 'File is not an OPD-generated squad file.',
      });
      continue;
    }

    const full = path.join(settingsDir, name);
    try {
      await fs.unlink(full);
      deletedNames.push(name);
      results.push({ fileName: name, deleted: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      const errorCode: OpdErrorCode =
        code === 'EBUSY' || code === 'EPERM' || code === 'EACCES' ? 'FILE_LOCKED' : 'UNKNOWN';
      results.push({
        fileName: name,
        deleted: false,
        errorCode,
        message:
          errorCode === 'FILE_LOCKED'
            ? 'File is currently locked by EA SPORTS FC 27.'
            : (err as Error)?.message ?? 'Delete failed.',
      });
      logger.warn(`Failed deleting ${name}`, err);
    }
  }

  if (deletedNames.length > 0) {
    await storage.removeRegistryEntries(deletedNames);
  }
  return results;
}
