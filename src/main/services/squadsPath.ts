import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FC27_CONTAINER } from '../../shared/fc27Schema';
import type { AppSettings, OpdFileRecord, SquadPathStatus } from '../../shared/types';

export async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function computeFileSha256(filePath: string): Promise<{ byteLength: number; sha256: string }> {
  const bytes = await fs.readFile(filePath);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { byteLength: bytes.byteLength, sha256 };
}

export function getCandidateSettingsDirs(customDir: string | null): string[] {
  const candidates: string[] = [];
  if (customDir) candidates.push(customDir);

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      candidates.push(path.join(localAppData, ...FC27_CONTAINER.defaultRelativeSettingsPath));
    }
    candidates.push(path.join(os.homedir(), 'Documents', ...FC27_CONTAINER.defaultRelativeSettingsPath));
  } else if (process.platform === 'linux') {
    const home = os.homedir();
    const steamRoots = [
      path.join(home, '.local', 'share', 'Steam', 'steamapps', 'compatdata'),
      path.join(home, '.steam', 'steam', 'steamapps', 'compatdata'),
    ];
    for (const root of steamRoots) {
      // Common EA FC Proton prefix location appended best-effort
      candidates.push(
        path.join(
          root,
          '2669320',
          'pfx',
          'drive_c',
          'users',
          'steamuser',
          'AppData',
          'Local',
          ...FC27_CONTAINER.defaultRelativeSettingsPath,
        ),
      );
    }
  }
  return candidates;
}

export async function resolveSettingsDir(settings: Pick<AppSettings, 'customSettingsDir'>): Promise<string | null> {
  for (const dir of getCandidateSettingsDirs(settings.customSettingsDir)) {
    try {
      const st = await fs.stat(dir);
      if (st.isDirectory()) return dir;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export async function findLatestBaseSquadFile(
  settingsDir: string,
  registryFiles: readonly OpdFileRecord[],
): Promise<{ path: string; mtimeMs: number } | null> {
  const registeredSet = new Set(registryFiles.map((f) => f.fileName));
  const entries = await fs.readdir(settingsDir);
  const onlineCandidates: { full: string; mtimeMs: number }[] = [];
  const localCandidates: { full: string; mtimeMs: number }[] = [];

  for (const name of entries) {
    if (name.startsWith('Squads_OPD_')) continue;
    if (registeredSet.has(name)) continue;
    if (name.endsWith('.tmp') || name.endsWith('.bak')) continue;
    const isOnline = name.startsWith('SquadOnline');
    const isLocal = name.startsWith('Squads');
    if (!isOnline && !isLocal) continue;
    const full = path.join(settingsDir, name);
    try {
      const st = await fs.stat(full);
      if (!st.isFile()) continue;
      if (isOnline) {
        onlineCandidates.push({ full, mtimeMs: st.mtimeMs });
      } else {
        localCandidates.push({ full, mtimeMs: st.mtimeMs });
      }
    } catch {
      // ignore unreadable entry
    }
  }

  onlineCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  localCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const top = onlineCandidates[0] ?? localCandidates[0];
  return top ? { path: top.full, mtimeMs: top.mtimeMs } : null;
}

export async function resolveSquadPaths(
  settings: Pick<AppSettings, 'customSettingsDir' | 'customBaseSquadPath'>,
  registryFiles: readonly OpdFileRecord[],
): Promise<SquadPathStatus> {
  if (settings.customBaseSquadPath && (await fileExists(settings.customBaseSquadPath))) {
    const baseFilePath = settings.customBaseSquadPath;
    const dir = (await resolveSettingsDir(settings)) ?? path.dirname(baseFilePath);
    let mtimeMs = 0;
    try {
      mtimeMs = (await fs.stat(baseFilePath)).mtimeMs;
    } catch {
      mtimeMs = 0;
    }
    return {
      found: true,
      settingsDir: dir,
      baseFilePath,
      baseFileName: path.basename(baseFilePath),
      baseFileMtimeMs: mtimeMs,
    };
  }

  const settingsDir = await resolveSettingsDir(settings);
  if (!settingsDir) {
    return {
      found: false,
      settingsDir: null,
      baseFilePath: null,
      baseFileName: null,
      errorCode: 'SETTINGS_FOLDER_NOT_FOUND',
    };
  }

  const baseFile = await findLatestBaseSquadFile(settingsDir, registryFiles);
  if (!baseFile) {
    return {
      found: false,
      settingsDir,
      baseFilePath: null,
      baseFileName: null,
      errorCode: 'NO_BASE_SQUADS_FOUND',
    };
  }

  return {
    found: true,
    settingsDir,
    baseFilePath: baseFile.path,
    baseFileName: path.basename(baseFile.path),
    baseFileMtimeMs: baseFile.mtimeMs,
  };
}

export async function allocateNextOpdFileSlot(
  settingsDir: string,
): Promise<{ fileName: string; displayName: string } | null> {
  const existing = new Set<string>();
  try {
    for (const name of await fs.readdir(settingsDir)) {
      existing.add(name);
    }
  } catch {
    // folder might be empty or unreadable; caller handles write error
  }

  for (let i = 1; i <= 99; i++) {
    const suffix = String(i).padStart(2, '0');
    const fileName = `Squads_OPD_${suffix}`;
    if (!existing.has(fileName)) {
      return { fileName, displayName: `${FC27_CONTAINER.opdDisplayNamePrefix}${suffix}` };
    }
  }
  return null;
}
