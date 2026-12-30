import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FC27_SAFE_CACHE_FOLDERS,
  clearFc27RuntimeCache,
  resolveFc27RootDir,
} from '../src/main/services/fc27CacheCleaner';

const createdDirs: string[] = [];

afterEach(async () => {
  while (createdDirs.length > 0) {
    const dir = createdDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('fc27CacheCleaner', () => {
  it('clears only the 4 temporary cache folders and preserves all saves and ini files', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'opd-fc27-cache-'));
    createdDirs.push(root);

    const settingsDir = path.join(root, 'settings');
    await fs.mkdir(settingsDir, { recursive: true });
    await fs.mkdir(path.join(root, 'replays'), { recursive: true });
    await fs.writeFile(path.join(settingsDir, 'Squads20261230174447482'), 'SAVE_DATA', 'utf8');
    await fs.writeFile(path.join(settingsDir, 'Settings20261230221320645'), 'SETTINGS_DATA', 'utf8');
    await fs.writeFile(path.join(root, 'fcsetup.ini'), 'CONFIG', 'utf8');
    await fs.writeFile(path.join(root, 'replays', 'goal.bin'), 'REPLAY', 'utf8');

    for (const folder of FC27_SAFE_CACHE_FOLDERS) {
      const folderPath = path.join(root, folder);
      await fs.mkdir(path.join(folderPath, 'nested'), { recursive: true });
      await fs.writeFile(path.join(folderPath, 'temp.bin'), '12345678', 'utf8');
      await fs.writeFile(path.join(folderPath, 'nested', 'chunk.bin'), 'abcd', 'utf8');
    }

    expect(resolveFc27RootDir(settingsDir)).toBe(root);

    const result = await clearFc27RuntimeCache(settingsDir, { skipProcessCheck: true });
    expect(result.ok).toBe(true);
    expect(result.removedFiles).toBe(8);
    expect(result.freedBytes).toBe(4 * (8 + 4));

    for (const folder of FC27_SAFE_CACHE_FOLDERS) {
      const remaining = await fs.readdir(path.join(root, folder));
      expect(remaining).toEqual([]);
    }

    // Protected files MUST remain completely intact
    expect(await fs.readFile(path.join(settingsDir, 'Squads20261230174447482'), 'utf8')).toBe('SAVE_DATA');
    expect(await fs.readFile(path.join(settingsDir, 'Settings20261230221320645'), 'utf8')).toBe('SETTINGS_DATA');
    expect(await fs.readFile(path.join(root, 'fcsetup.ini'), 'utf8')).toBe('CONFIG');
    expect(await fs.readFile(path.join(root, 'replays', 'goal.bin'), 'utf8')).toBe('REPLAY');
  });
});
