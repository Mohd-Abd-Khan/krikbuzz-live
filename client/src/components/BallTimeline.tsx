import { Bot, Clock, Zap } from 'lucide-react';
import type { BallRecord } from '../types/api';
import { ballBadgeClass, ballBadgeText } from './ScoreHeader';

interface BallTimelineProps {
  balls: BallRecord[];
  loading: boolean;
}

export function BallTimeline({ balls, loading }: BallTimelineProps) {
  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl bg-white/5 border border-white/5" />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center">
        <Clock className="mx-auto h-7 w-7 text-slate-500" />
        <h3 className="mt-2 text-sm font-semibold text-slate-200">Waiting for first delivery</h3>
        <p className="mt-1 text-xs text-slate-400">
          Balls appear here in real time the moment they are persisted.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1 kb-scroll" aria-label="Ball-by-ball commentary">
      {balls.map((ball) => {
        const overLabel = `${ball.over - 1}.${ball.ball}`;
        return (
          <article
            key={ball.seq}
            className="kb-animate-in rounded-xl border border-white/10 bg-slate-900/55 p-3.5 transition hover:border-white/20"
          >
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center shrink-0 gap-1">
                <span
                  className={`inline-flex h-9 min-w-[2.4rem] items-center justify-center rounded-lg border px-1.5 text-xs font-extrabold tabular-nums ${ballBadgeClass(ball)}`}
                >
                  {ballBadgeText(ball)}
                </span>
                <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                  {overLabel}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-white">
                    <span>{ball.bowler}</span>
                    <span className="text-slate-400 font-normal"> to </span>
                    <span>{ball.batter}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                    {!ball.isLegal && (
                      <span className="rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 font-semibold text-amber-300 uppercase">
                        {ball.extraType}
                      </span>
                    )}
                    <span className="text-slate-500">#{ball.seq}</span>
                  </div>
                </div>

                <div className="mt-1.5 flex items-start gap-2 text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {ball.commentary ? (
                    <>
                      {ball.commentarySource === 'ai' ? (
                        <Bot className="h-4 w-4 shrink-0 text-sky-400 mt-0.5" aria-label="AI commentary" />
                      ) : (
                        <Zap className="h-4 w-4 shrink-0 text-slate-500 mt-0.5" aria-label="Auto commentary" />
                      )}
                      <span>{ball.commentary}</span>
                    </>
                  ) : (
                    <span className="text-slate-500 italic">Generating commentary...</span>
                  )}
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
