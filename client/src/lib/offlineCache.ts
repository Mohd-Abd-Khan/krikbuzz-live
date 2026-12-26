import type { MatchScoreboard, MatchSummary } from '../types/api';

interface CachedSnapshot {
  match: MatchSummary;
  scoreboard: MatchScoreboard;
  savedAt: string;
}

const KEY_PREFIX = 'krikbuzz_snapshot_';

export function saveScorecardSnapshot(
  matchId: string,
  match: MatchSummary,
  scoreboard: MatchScoreboard,
): void {
  try {
    const payload: CachedSnapshot = {
      match,
      scoreboard,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${KEY_PREFIX}${matchId}`, JSON.stringify(payload));
  } catch {
    // Ignore quota / private mode errors
  }
}

export function loadScorecardSnapshot(matchId: string): CachedSnapshot | null {
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw) as CachedSnapshot;
  } catch {
    return null;
  }
}
