/** Is the installed Android app older than the published one, and was that notice dismissed? */

/** "unknown": a test build or an unreadable version, for which an update must not be offered. */
export type UpdateStatus = "current" | "outdated" | "unknown";

/** "1.0.10" -> [1, 0, 10]; null for anything but plain numbers and dots ("1.0.1-debug", ""). */
function versionParts(version: unknown): number[] | null {
  if (typeof version !== "string" || !/^\d{1,9}(\.\d{1,9}){0,3}$/.test(version)) return null;
  return version.split(".").map(Number);
}

export function updateStatus(installed: unknown, latest: unknown): UpdateStatus {
  const a = versionParts(installed);
  const b = versionParts(latest);
  if (!a || !b) return "unknown";
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference < 0 ? "outdated" : "current";
  }
  return "current";
}

const DISMISSED_KEY = "pc-update-dismissed";

/** Dismissing holds for one version: the next release shows the notice again. */
export function isUpdateDismissed(version: string): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === version;
  } catch (e) {
    console.warn("Can't read the dismissed app update; showing the notice.", e);
    return false;
  }
}

export function rememberUpdateDismissed(version: string): void {
  try {
    window.localStorage.setItem(DISMISSED_KEY, version);
  } catch (e) {
    console.warn("Can't save the dismissed app update; the notice returns next time.", e);
  }
}
