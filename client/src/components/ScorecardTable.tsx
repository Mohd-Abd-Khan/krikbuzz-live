import type { InningsScoreboard } from '../types/api';

interface ScorecardTableProps {
  innings: InningsScoreboard;
  title: string;
}

export function ScorecardTable({ innings, title }: ScorecardTableProps) {
  return (
    <div className="kb-panel rounded-2xl p-4 sm:p-5 space-y-5">
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <h3 className="text-sm sm:text-base font-bold text-white">{title}</h3>
        <div className="text-sm font-extrabold text-sky-300 tabular-nums">
          {innings.totalRuns}/{innings.wickets} ({innings.overs} ov)
        </div>
      </div>

      {/* Batting */}
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
          Batting
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-white/10 text-[11px] text-slate-400 uppercase">
                <th className="py-1.5 pr-2 font-semibold">Batter</th>
                <th className="py-1.5 px-2 font-semibold text-right">R</th>
                <th className="py-1.5 px-2 font-semibold text-right">B</th>
                <th className="py-1.5 px-2 font-semibold text-right hidden sm:table-cell">4s</th>
                <th className="py-1.5 px-2 font-semibold text-right hidden sm:table-cell">6s</th>
                <th className="py-1.5 pl-2 font-semibold text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 tabular-nums">
              {innings.batters.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-xs text-slate-500">
                    No batters yet.
                  </td>
                </tr>
              ) : (
                innings.batters.map((bat) => (
                  <tr key={bat.name}>
                    <td className="py-2 pr-2">
                      <div className="font-medium text-white">
                        {bat.name}
                        {bat.onStrike && <span className="ml-1 text-emerald-400">*</span>}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {bat.isOut ? bat.dismissal : 'not out'}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right font-bold text-white">{bat.runs}</td>
                    <td className="py-2 px-2 text-right text-slate-300">{bat.balls}</td>
                    <td className="py-2 px-2 text-right text-slate-300 hidden sm:table-cell">{bat.fours}</td>
                    <td className="py-2 px-2 text-right text-slate-300 hidden sm:table-cell">{bat.sixes}</td>
                    <td className="py-2 pl-2 text-right text-slate-300">{bat.strikeRate.toFixed(1)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bowling */}
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
          Bowling
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-white/10 text-[11px] text-slate-400 uppercase">
                <th className="py-1.5 pr-2 font-semibold">Bowler</th>
                <th className="py-1.5 px-2 font-semibold text-right">O</th>
                <th className="py-1.5 px-2 font-semibold text-right">R</th>
                <th className="py-1.5 px-2 font-semibold text-right">W</th>
                <th className="py-1.5 pl-2 font-semibold text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 tabular-nums">
              {innings.bowlers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-center text-xs text-slate-500">
                    No bowlers yet.
                  </td>
                </tr>
              ) : (
                innings.bowlers.map((bowl) => (
                  <tr key={bowl.name}>
                    <td className="py-2 pr-2 font-medium text-white">{bowl.name}</td>
                    <td className="py-2 px-2 text-right text-slate-300">{bowl.overs}</td>
                    <td className="py-2 px-2 text-right text-slate-300">{bowl.runsConceded}</td>
                    <td className="py-2 px-2 text-right font-bold text-rose-300">{bowl.wickets}</td>
                    <td className="py-2 pl-2 text-right text-slate-300">{bowl.economy.toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
