import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ClearFc27CacheResult } from '../../shared/types';
import { logger } from './logger';

const execFileAsync = promisify(execFile);

/** Strictly temporary FC 27 runtime cache directories (never settings/, replays/, scu/, or .ini) */
export const FC27_SAFE_CACHE_FOLDERS = [
  'filesystemcache',
  'umcache',
  'twinkle_temp',
  'cache',
] as const;

export async function isFc27ProcessRunning(): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  try {
    const { stdout } = await execFileAsync(
      'tasklist',
      ['/FI', 'IMAGENAME eq FC27.exe', '/NH'],
      { timeout: 3000, windowsHide: true },
    );
    return /fc27\.exe/i.test(stdout);
  } catch {
    return false;
  }
}

export function resolveFc27RootDir(settingsDir: string | null): string | null {
  if (settingsDir) {
    if (path.basename(settingsDir).toLowerCase() === 'settings') {
      return path.dirname(settingsDir);
    }
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, 'EA SPORTS FC 27');
  }
  return null;
}

async function measureEntry(targetPath: string): Promise<{ files: number; bytes: number }> {
  try {
    const st = await fs.lstat(targetPath);
    if (!st.isDirectory()) {
      return { files: 1, bytes: st.size };
    }
    const entries = await fs.readdir(targetPath);
    let files = 0;
    let bytes = 0;
    for (const name of entries) {
      const sub = await measureEntry(path.join(targetPath, name));
      files += sub.files;
      bytes += sub.bytes;
    }
    return { files, bytes };
  } catch {
    return { files: 0, bytes: 0 };
  }
}

export async function clearFc27RuntimeCache(
  settingsDir: string | null,
  options?: { skipProcessCheck?: boolean },
): Promise<ClearFc27CacheResult> {
  if (!options?.skipProcessCheck && (await isFc27ProcessRunning())) {
    return { ok: false, reason: 'GAME_RUNNING', removedFiles: 0, freedBytes: 0 };
  }

  const fcRoot = resolveFc27RootDir(settingsDir);
  if (!fcRoot) {
    return { ok: false, reason: 'DIR_NOT_FOUND', removedFiles: 0, freedBytes: 0 };
  }

  try {
    const st = await fs.stat(fcRoot);
    if (!st.isDirectory()) {
      return { ok: false, reason: 'DIR_NOT_FOUND', removedFiles: 0, freedBytes: 0 };
    }
  } catch {
    return { ok: false, reason: 'DIR_NOT_FOUND', removedFiles: 0, freedBytes: 0 };
  }

  let removedFiles = 0;
  let freedBytes = 0;

  try {
    for (const folderName of FC27_SAFE_CACHE_FOLDERS) {
      const folderPath = path.join(fcRoot, folderName);
      let children: string[];
      try {
        const st = await fs.stat(folderPath);
        if (!st.isDirectory()) continue;
        children = await fs.readdir(folderPath);
      } catch {
        continue;
      }

      for (const child of children) {
        const childPath = path.join(folderPath, child);
        const stats = await measureEntry(childPath);
        await fs.rm(childPath, { recursive: true, force: true });
        removedFiles += stats.files;
        freedBytes += stats.bytes;
      }
    }

    logger.info(
      `Cleared FC 27 runtime cache at ${fcRoot}: ${removedFiles} files (${freedBytes} bytes).`,
    );
    return { ok: true, removedFiles, freedBytes };
  } catch (err) {
    const msg = (err as Error)?.message ?? 'Failed clearing FC 27 runtime cache.';
    logger.warn('clearFc27RuntimeCache failed', err);
    return { ok: false, reason: 'FAILED', removedFiles, freedBytes, message: msg };
  }
}
