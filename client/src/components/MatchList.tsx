import { Radio } from 'lucide-react';
import type { MatchSummary } from '../types/api';

interface MatchListProps {
  matches: MatchSummary[];
  activeMatchId: string;
  onSelectMatch: (matchId: string) => void;
}

export function MatchList({ matches, activeMatchId, onSelectMatch }: MatchListProps) {
  if (matches.length <= 1) return null;

  return (
    <div className="flex gap-2.5 overflow-x-auto pb-1 kb-scroll" role="tablist" aria-label="Available matches">
      {matches.map((m) => {
        const isActive = m.matchId === activeMatchId;
        const sb = m.scoreboard?.active;
        return (
          <button
            key={m.matchId}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectMatch(m.matchId)}
            className={`shrink-0 rounded-xl border px-3.5 py-2.5 text-left transition ${
              isActive
                ? 'border-sky-500/50 bg-sky-500/10 text-white'
                : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
              <Radio className="h-3 w-3 text-rose-400" />
              <span>{m.matchId === 'demo' ? 'DEMO LIVE' : m.status.toUpperCase()}</span>
            </div>
            <div className="mt-0.5 text-xs font-bold whitespace-nowrap">{m.title}</div>
            {sb && (
              <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                {sb.totalRuns}/{sb.wickets} ({sb.overs} ov)
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
