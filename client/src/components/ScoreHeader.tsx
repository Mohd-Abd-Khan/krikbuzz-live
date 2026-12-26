import { AlertTriangle, MapPin, Radio, Sparkles, Target } from 'lucide-react';
import type { BallRecord, MatchScoreboard, MatchSummary } from '../types/api';

interface ScoreHeaderProps {
  match: MatchSummary;
  scoreboard: MatchScoreboard;
  isStaleOffline: boolean;
  cachedAt: string | null;
  lastSeq: number;
  summaryHighlights: string[];
}

export function ballBadgeClass(ball: BallRecord): string {
  if (ball.isWicket) return 'bg-rose-500 text-white border-rose-400/50';
  if (ball.batterRuns === 6) return 'bg-violet-500 text-white border-violet-400/50';
  if (ball.batterRuns === 4) return 'bg-emerald-500 text-slate-950 border-emerald-400/50';
  if (ball.extraType === 'wide' || ball.extraType === 'noball') {
    return 'bg-amber-500/20 text-amber-300 border-amber-400/40';
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    return 'bg-sky-500/20 text-sky-300 border-sky-400/40';
  }
  if (ball.batterRuns === 0) return 'bg-slate-800 text-slate-300 border-white/10';
  return 'bg-slate-700/80 text-white border-white/15';
}

export function ballBadgeText(ball: BallRecord): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.extras > 1 ? `${ball.extras}Wd` : 'Wd';
  if (ball.extraType === 'noball') return ball.batterRuns > 0 ? `${ball.batterRuns}Nb` : 'Nb';
  if (ball.extraType === 'bye') return `${ball.extras}B`;
  if (ball.extraType === 'legbye') return `${ball.extras}Lb`;
  return String(ball.batterRuns);
}

export function ScoreHeader({
  match,
  scoreboard,
  isStaleOffline,
  cachedAt,
  lastSeq,
  summaryHighlights,
}: ScoreHeaderProps) {
  const active = scoreboard.active;
  const battingTeamInfo =
    match.teamA.name === scoreboard.battingTeam ? match.teamA : match.teamB;
  const bowlingTeamInfo =
    match.teamA.name === scoreboard.bowlingTeam ? match.teamA : match.teamB;

  const activeStrikerStats = active.batters.find((b) => b.name === active.activeStriker);
  const activeNonStrikerStats = active.batters.find((b) => b.name === active.activeNonStriker);
  const activeBowlerStats = active.bowlers.find((b) => b.name === active.activeBowler);

  const recentSix = [...scoreboard.recentBalls].sort((a, b) => a.seq - b.seq).slice(-8);

  return (
    <section
      aria-label="Live match scoreboard"
      className="kb-hero-bg overflow-hidden rounded-2xl border border-white/10 shadow-2xl"
    >
      {isStaleOffline && (
        <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/15 px-4 py-2 text-xs font-medium text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Offline mode — showing last cached scorecard
            {cachedAt ? ` from ${new Date(cachedAt).toLocaleTimeString()}` : ''}. Live updates will resume automatically on reconnect.
          </span>
        </div>
      )}

      <div className="p-4 sm:p-6">
        {/* Top Metadata Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-white/10">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-rose-300">
              <Radio className="h-3 w-3 kb-live-dot" />
              {match.status === 'completed' ? 'FINAL' : 'LIVE'}
            </span>
            <span className="text-xs font-semibold text-slate-300">{match.series}</span>
            <span className="text-xs text-slate-500">•</span>
            <span className="inline-flex items-center gap-1 text-xs text-slate-400">
              <MapPin className="h-3 w-3" />
              {match.venue}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
            <span className="rounded-md bg-white/5 border border-white/10 px-2 py-0.5">
              ID: <strong className="text-slate-200">{match.matchId}</strong>
            </span>
            <span className="rounded-md bg-white/5 border border-white/10 px-2 py-0.5">
              Innings {scoreboard.currentInnings}/2
            </span>
            <span className="hidden sm:inline rounded-md bg-white/5 border border-white/10 px-2 py-0.5">
              Seq #{lastSeq}
            </span>
          </div>
        </div>

        {/* Main Score Row */}
        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: battingTeamInfo.color }}
              />
              <span className="text-sm sm:text-base font-bold text-white">
                {battingTeamInfo.name}
              </span>
              <span className="text-xs font-semibold text-slate-400">
                vs {bowlingTeamInfo.name}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <div className="text-4xl sm:text-6xl font-extrabold tracking-tight text-white tabular-nums">
                {active.totalRuns}
                <span className="text-slate-400 font-bold">/{active.wickets}</span>
              </div>
              <div className="text-lg sm:text-2xl font-semibold text-sky-300 tabular-nums">
                ({active.overs} ov)
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-300">
              <div className="tabular-nums">
                <span className="text-slate-400">CRR </span>
                <strong className="text-white">{active.runRate.toFixed(2)}</strong>
              </div>
              <div className="tabular-nums">
                <span className="text-slate-400">Over </span>
                <strong className="text-white">
                  {active.currentOver} ({active.currentOverLegalBalls}/6)
                </strong>
              </div>
              <div className="tabular-nums">
                <span className="text-slate-400">Extras </span>
                <strong className="text-white">{active.extras.total}</strong>
                <span className="text-slate-500 text-xs">
                  {' '}
                  (w {active.extras.wides}, nb {active.extras.noBalls}, b {active.extras.byes}, lb {active.extras.legByes})
                </span>
              </div>
            </div>

            {scoreboard.innings2 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span className="rounded-md bg-white/5 px-2 py-1 tabular-nums">
                  1st Inn: <strong className="text-white">{scoreboard.innings1.totalRuns}/{scoreboard.innings1.wickets}</strong> ({scoreboard.innings1.overs})
                </span>
                {scoreboard.target !== null && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 border border-sky-500/25 px-2 py-1 text-sky-200 tabular-nums">
                    <Target className="h-3.5 w-3.5" />
                    Target {scoreboard.target} • Need {scoreboard.requiredRuns} off {scoreboard.ballsRemaining}b (RRR {scoreboard.requiredRunRate?.toFixed(2)})
                  </span>
                )}
              </div>
            )}

            {match.statusNote && (
              <p className="mt-2.5 text-xs font-medium text-emerald-300/90">
                {match.statusNote}
              </p>
            )}
          </div>

          {/* Current Batters & Bowler Panel */}
          <div className="lg:col-span-5 grid grid-cols-1 gap-2.5">
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                At the Crease
              </div>
              <div className="space-y-2 text-sm">
                {[activeStrikerStats, activeNonStrikerStats].map((bat, idx) =>
                  bat ? (
                    <div key={bat.name} className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-100 truncate">
                        {bat.name}
                        {idx === 0 && (
                          <span className="ml-1.5 text-emerald-400 font-bold" aria-label="On strike">
                            *
                          </span>
                        )}
                      </span>
                      <span className="tabular-nums text-xs sm:text-sm shrink-0">
                        <strong className="text-white">{bat.runs}</strong>
                        <span className="text-slate-400"> ({bat.balls})</span>
                        <span className="ml-2 text-slate-500 text-xs">SR {bat.strikeRate}</span>
                      </span>
                    </div>
                  ) : null,
                )}
                {!activeStrikerStats && !activeNonStrikerStats && (
                  <div className="text-xs text-slate-400">Waiting for opening pair...</div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Current Bowler
                  </div>
                  <div className="mt-0.5 text-sm font-medium text-white">
                    {activeBowlerStats?.name ?? 'Pending next delivery'}
                  </div>
                </div>
                {activeBowlerStats && (
                  <div className="text-right tabular-nums">
                    <div className="text-sm font-bold text-white">
                      {activeBowlerStats.wickets}-{activeBowlerStats.runsConceded}
                    </div>
                    <div className="text-xs text-slate-400">
                      {activeBowlerStats.overs} ov • Econ {activeBowlerStats.economy.toFixed(1)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* This Over / Recent Deliveries Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
            Recent
          </span>
          {recentSix.length === 0 ? (
            <span className="text-xs text-slate-500">First ball coming up...</span>
          ) : (
            recentSix.map((ball) => (
              <span
                key={ball.seq}
                title={`${ball.over - 1}.${ball.ball} — ${ball.bowler} to ${ball.batter}: ${ball.totalRuns} run(s)`}
                className={`inline-flex h-8 min-w-[2rem] items-center justify-center rounded-lg border px-2 text-xs font-bold tabular-nums transition ${ballBadgeClass(ball)}`}
              >
                {ballBadgeText(ball)}
              </span>
            ))
          )}
        </div>

        {/* AI Innings Highlights (Bonus) */}
        {summaryHighlights.length > 0 && (
          <div className="mt-4 rounded-xl border border-sky-500/20 bg-sky-500/5 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300 mb-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              Innings Snapshot
            </div>
            <ul className="grid grid-cols-1 gap-1 sm:grid-cols-3 text-xs text-slate-300">
              {summaryHighlights.slice(0, 3).map((line, i) => (
                <li key={i} className="leading-relaxed">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
