import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { loadScorecardSnapshot, saveScorecardSnapshot } from '../lib/offlineCache';
import { type ConnectionState, MatchWebSocketClient } from '../lib/wsClient';
import type {
  BallRecord,
  ChatMessage,
  LeaderboardEntry,
  MatchScoreboard,
  MatchSummary,
} from '../types/api';

export interface MatchStreamState {
  match: MatchSummary | null;
  scoreboard: MatchScoreboard | null;
  balls: BallRecord[];
  chatMessages: ChatMessage[];
  leaderboard: LeaderboardEntry[];
  summaryHighlights: string[];
  connectionState: ConnectionState;
  reconnectAttempt: number;
  isStaleOffline: boolean;
  cachedAt: string | null;
  lastSeq: number;
  loading: boolean;
  error: string | null;
  refreshLeaderboard: () => Promise<void>;
  refreshMatch: () => Promise<void>;
}

export function useMatchStream(matchId: string): MatchStreamState {
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [scoreboard, setScoreboard] = useState<MatchScoreboard | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [summaryHighlights, setSummaryHighlights] = useState<string[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [isStaleOffline, setIsStaleOffline] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [lastSeq, setLastSeq] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const seenSeqRef = useRef<Set<number>>(new Set());
  const wsClientRef = useRef<MatchWebSocketClient | null>(null);
  const matchRef = useRef<MatchSummary | null>(null);

  const mergeBall = useCallback((incoming: BallRecord) => {
    if (seenSeqRef.current.has(incoming.seq)) return;
    seenSeqRef.current.add(incoming.seq);
    setBalls((prev) => {
      const next = [incoming, ...prev];
      next.sort((a, b) => b.seq - a.seq);
      return next.slice(0, 120);
    });
    setLastSeq((prev) => Math.max(prev, incoming.seq));
  }, []);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const res = await api.getLeaderboard(matchId);
      setLeaderboard(res.leaderboard);
    } catch {
      // Non-fatal background refresh
    }
  }, [matchId]);

  const refreshMatch = useCallback(async () => {
    try {
      const res = await api.getMatch(matchId);
      matchRef.current = res.match;
      setMatch(res.match);
      setScoreboard(res.scoreboard);
      setIsStaleOffline(false);
      setCachedAt(null);
      saveScorecardSnapshot(matchId, res.match, res.scoreboard);
    } catch {
      // Leave existing snapshot visible
    }
  }, [matchId]);

  useEffect(() => {
    let cancelled = false;
    seenSeqRef.current = new Set();
    setLoading(true);
    setError(null);
    setBalls([]);
    setChatMessages([]);
    setLeaderboard([]);
    setSummaryHighlights([]);

    async function bootstrap() {
      let initialSeq = 0;
      try {
        const [matchRes, chatRes, lbRes, sumRes] = await Promise.all([
          api.getMatch(matchId),
          api.getChatHistory(matchId),
          api.getLeaderboard(matchId),
          api.getSummary(matchId).catch(() => ({ highlights: [] as string[], source: 'fallback' as const })),
        ]);

        if (cancelled) return;

        matchRef.current = matchRes.match;
        setMatch(matchRes.match);
        setScoreboard(matchRes.scoreboard);
        setChatMessages(chatRes.messages);
        setLeaderboard(lbRes.leaderboard);
        setSummaryHighlights(sumRes.highlights ?? []);
        setIsStaleOffline(false);
        setCachedAt(null);
        saveScorecardSnapshot(matchId, matchRes.match, matchRes.scoreboard);

        const initialBalls = [...matchRes.scoreboard.recentBalls].sort((a, b) => b.seq - a.seq);
        for (const b of initialBalls) {
          seenSeqRef.current.add(b.seq);
        }
        setBalls(initialBalls);

        initialSeq = matchRes.scoreboard.lastSeq || (initialBalls[0]?.seq ?? 0);
        setLastSeq(initialSeq);
      } catch (err) {
        if (cancelled) return;
        const cached = loadScorecardSnapshot(matchId);
        if (cached) {
          matchRef.current = cached.match;
          setMatch(cached.match);
          setScoreboard(cached.scoreboard);
          setBalls(cached.scoreboard.recentBalls);
          setIsStaleOffline(true);
          setCachedAt(cached.savedAt);
          setConnectionState('offline');
          initialSeq = cached.scoreboard.lastSeq || 0;
        } else {
          setError(err instanceof Error ? err.message : 'Unable to load match data');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }

      if (cancelled) return;

      const client = new MatchWebSocketClient(matchId, initialSeq, {
        onStatusChange: (state, attempt) => {
          if (cancelled) return;
          setConnectionState(state);
          setReconnectAttempt(attempt);
          if (state === 'live') {
            setIsStaleOffline(false);
          } else if (state === 'offline') {
            setIsStaleOffline(true);
          }
        },
        onMessage: (evt) => {
          if (cancelled) return;

          if (evt.type === 'ball') {
            const incomingBall = evt as unknown as BallRecord;
            mergeBall(incomingBall);

            if (evt.scoreboard) {
              const sb = evt.scoreboard as MatchScoreboard;
              setScoreboard(sb);
              setIsStaleOffline(false);
              setCachedAt(null);
              if (matchRef.current) {
                const updatedMatch: MatchSummary = {
                  ...matchRef.current,
                  lastSeq: Math.max(matchRef.current.lastSeq, incomingBall.seq),
                  statusNote:
                    typeof evt.statusNote === 'string'
                      ? evt.statusNote
                      : matchRef.current.statusNote,
                  currentInnings: sb.currentInnings,
                  cycle: sb.cycle,
                  battingTeam: sb.battingTeam,
                  bowlingTeam: sb.bowlingTeam,
                };
                matchRef.current = updatedMatch;
                setMatch(updatedMatch);
                saveScorecardSnapshot(matchId, updatedMatch, sb);
              }
            } else {
              void refreshMatch();
            }
            return;
          }

          if (evt.type === 'innings_change' && evt.scoreboard) {
            const sb = evt.scoreboard as MatchScoreboard;
            setScoreboard(sb);
            setIsStaleOffline(false);
            setCachedAt(null);
            if (matchRef.current) {
              const updatedMatch: MatchSummary = {
                ...matchRef.current,
                cycle: typeof evt.cycle === 'number' ? evt.cycle : sb.cycle,
                currentInnings: typeof evt.innings === 'number' ? evt.innings : sb.currentInnings,
                battingTeam: typeof evt.battingTeam === 'string' ? evt.battingTeam : sb.battingTeam,
                bowlingTeam: typeof evt.bowlingTeam === 'string' ? evt.bowlingTeam : sb.bowlingTeam,
                statusNote: typeof evt.statusNote === 'string' ? evt.statusNote : matchRef.current.statusNote,
              };
              matchRef.current = updatedMatch;
              setMatch(updatedMatch);
              saveScorecardSnapshot(matchId, updatedMatch, sb);
            }
            return;
          }

          if (evt.type === 'innings_summary' && Array.isArray(evt.highlights)) {
            setSummaryHighlights(evt.highlights as string[]);
            return;
          }

          if (evt.type === 'commentary' && typeof evt.seq === 'number' && typeof evt.text === 'string') {
            const targetSeq = evt.seq;
            const text = evt.text;
            const source = evt.source === 'ai' ? 'ai' : 'fallback';
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === targetSeq
                  ? { ...b, commentary: text, commentarySource: source }
                  : b,
              ),
            );
            return;
          }

          if (evt.type === 'chat' && typeof evt.id === 'string') {
            const incoming = evt as unknown as ChatMessage;
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === incoming.id)) return prev;
              return [...prev, incoming].slice(-120);
            });
            return;
          }

          if (evt.type === 'leaderboard' && Array.isArray(evt.leaderboard)) {
            setLeaderboard(evt.leaderboard as LeaderboardEntry[]);
            return;
          }

          if (evt.type === 'connected' && typeof evt.replayed === 'number' && evt.replayed > 0) {
            void refreshMatch();
          }
        },
      });

      wsClientRef.current = client;
      client.connect();
    }

    void bootstrap();

    const handleOnline = () => {
      wsClientRef.current?.connect();
    };
    const handleOffline = () => {
      setConnectionState('offline');
      setIsStaleOffline(true);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      wsClientRef.current?.disconnect();
      wsClientRef.current = null;
    };
  }, [matchId, mergeBall, refreshMatch]);

  return {
    match,
    scoreboard,
    balls,
    chatMessages,
    leaderboard,
    summaryHighlights,
    connectionState,
    reconnectAttempt,
    isStaleOffline,
    cachedAt,
    lastSeq,
    loading,
    error,
    refreshLeaderboard,
    refreshMatch,
  };
}
