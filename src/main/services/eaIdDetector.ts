import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Best-effort local EA ID detection.
 * Never reads cookies, tokens, or encrypted auth files — falls back cleanly to OS username or "Player".
 */
export async function detectEaId(): Promise<string> {
  const candidates: string[] = [];
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Electronic Arts', 'EA Desktop', 'Logs'));
    candidates.push(path.join(process.env.LOCALAPPDATA, 'EA SPORTS FC 27', 'fcsetup.ini'));
  }

  for (const target of candidates) {
    try {
      const st = await fs.stat(target);
      if (st.isDirectory()) {
        const files = (await fs.readdir(target)).filter((f) => f.endsWith('.log')).slice(-3);
        for (const f of files) {
          const content = await fs.readFile(path.join(target, f), 'utf8').catch(() => '');
          const match = content.match(/"(?:persona|eaId|personaName|displayName)"\s*[:=]\s*"([A-Za-z0-9_.-]{3,24})"/);
          if (match?.[1]) return match[1];
        }
      }
    } catch {
      // Ignore permission/missing errors
    }
  }

  try {
    const user = os.userInfo().username.trim();
    if (user && user.length >= 2 && user.length <= 24) {
      return user;
    }
  } catch {
    // ignore
  }
  return 'Player';
}
