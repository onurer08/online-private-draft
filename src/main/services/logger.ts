import fs from 'node:fs';
import path from 'node:path';

const MAX_LOG_BYTES = 2 * 1024 * 1024; // 2 MB rolling limit

let logFilePath: string | null = null;
let logsDirPath: string | null = null;

export function initLogger(userDataPath: string): string {
  logsDirPath = path.join(userDataPath, 'logs');
  fs.mkdirSync(logsDirPath, { recursive: true });
  logFilePath = path.join(logsDirPath, 'opd.log');

  try {
    if (fs.existsSync(logFilePath) && fs.statSync(logFilePath).size > MAX_LOG_BYTES) {
      const backup = path.join(logsDirPath, 'opd.prev.log');
      fs.rmSync(backup, { force: true });
      fs.renameSync(logFilePath, backup);
    }
  } catch {
    // Best-effort log rotation
  }

  writeLog('INFO', 'Logger initialized.');
  return logsDirPath;
}

export function getLogsDir(): string | null {
  return logsDirPath;
}

function writeLog(level: 'INFO' | 'WARN' | 'ERROR', message: string, detail?: unknown): void {
  const line = [
    new Date().toISOString(),
    `[${level}]`,
    message,
    detail !== undefined ? safeSerialize(detail) : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (level === 'ERROR') {
    console.error(line);
  } else if (level === 'WARN') {
    console.warn(line);
  } else {
    console.log(line);
  }

  if (!logFilePath) return;
  try {
    fs.appendFileSync(logFilePath, `${line}\n`, 'utf8');
  } catch {
    // Never crash the app because logging failed
  }
}

function safeSerialize(detail: unknown): string {
  if (detail instanceof Error) {
    return `${detail.name}: ${detail.message}${detail.stack ? ` | ${detail.stack}` : ''}`;
  }
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}

export const logger = {
  info: (msg: string, detail?: unknown): void => writeLog('INFO', msg, detail),
  warn: (msg: string, detail?: unknown): void => writeLog('WARN', msg, detail),
  error: (msg: string, detail?: unknown): void => writeLog('ERROR', msg, detail),
};
