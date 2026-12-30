import { FC27_CONTAINER } from './fc27Schema';
import type { OpdFileRecord } from './types';

/**
 * Determines whether a filename inside the FC 27 `settings` folder is safe to clean.
 * Matches ONLY:
 *   - `/^Squads_OPD_\d{2}$/`
 *   - OR a timestamped `Squads\d{17}` file explicitly registered in `opd-files-registry.json`.
 * Never matches any original user `Squads*`, `Settings*`, `SquadOnline*`, etc.
 */
export function isCleanableOpdFile(
  fileName: string,
  registryFiles: readonly OpdFileRecord[],
): boolean {
  if (FC27_CONTAINER.opdSquadFileRegex.test(fileName)) return true;
  if (FC27_CONTAINER.nativeSquadFileRegex.test(fileName)) {
    return registryFiles.some((r) => r.fileName === fileName);
  }
  return false;
}
