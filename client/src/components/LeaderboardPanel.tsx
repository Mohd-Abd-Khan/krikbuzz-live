import { Trophy, Award } from 'lucide-react';
import type { LeaderboardEntry } from '../types/api';

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
  currentUserId?: string;
}

export function LeaderboardPanel({ entries, currentUserId }: LeaderboardPanelProps) {
  return (
    <div className="kb-panel rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="flex items-center gap-2 text-sm sm:text-base font-bold text-white">
          <Trophy className="h-4 w-4 text-amber-400" />
          Live Prediction Leaderboard
        </h3>
        <span className="text-[11px] font-medium text-slate-400">
          Updates after every over
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center">
          <Award className="mx-auto h-7 w-7 text-slate-500" />
          <p className="mt-2 text-sm font-semibold text-slate-200">No scored predictions yet</p>
          <p className="mt-1 text-xs text-slate-400">
            Submit an over prediction to appear here once the over finishes.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-3 font-semibold">Rank</th>
                <th className="py-2 pr-3 font-semibold">Fan</th>
                <th className="py-2 px-2 font-semibold text-right">Pts</th>
                <th className="py-2 px-2 font-semibold text-right">Exact</th>
                <th className="py-2 pl-2 font-semibold text-right hidden sm:table-cell">Recent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 tabular-nums">
              {entries.map((entry) => {
                const isMe = entry.userId === currentUserId;
                return (
                  <tr
                    key={entry.userId}
                    className={`transition ${isMe ? 'bg-sky-500/10' : 'hover:bg-white/[0.03]'}`}
                  >
                    <td className="py-2.5 pr-3 font-bold">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                          entry.rank === 1
                            ? 'bg-amber-500/20 text-amber-300'
                            : entry.rank === 2
                              ? 'bg-slate-300/20 text-slate-200'
                              : entry.rank === 3
                                ? 'bg-orange-500/20 text-orange-300'
                                : 'text-slate-400'
                        }`}
                      >
                        {entry.rank}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-white">
                      {entry.userName}
                      {isMe && (
                        <span className="ml-1.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                          You
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-extrabold text-emerald-300">
                      {entry.totalPoints}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-300">
                      {entry.correctPredictions}
                      <span className="text-slate-500 text-xs">/{entry.totalScored}</span>
                    </td>
                    <td className="py-2.5 pl-2 text-right hidden sm:table-cell">
                      <div className="inline-flex items-center gap-1">
                        {entry.recentPoints.slice(0, 4).map((pts, i) => (
                          <span
                            key={i}
                            className={`inline-flex h-5 min-w-[1.5rem] items-center justify-center rounded text-[10px] font-bold ${
                              pts === 10
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : pts === 3
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {pts}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
