import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock, Target, Loader2, Sparkles } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { api } from '../lib/api';
import type { MatchScoreboard, PredictionBucket, PredictionRecord } from '../types/api';

interface PredictionsPanelProps {
  matchId: string;
  oversPerInnings: number;
  scoreboard: MatchScoreboard;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; desc: string }> = [
  { value: '0-5', label: '0–5 runs', desc: 'Tight over / wickets' },
  { value: '6-10', label: '6–10 runs', desc: 'Steady rotation' },
  { value: '11+', label: '11+ runs', desc: 'Big boundary over' },
];

export function PredictionsPanel({
  matchId,
  oversPerInnings,
  scoreboard,
}: PredictionsPanelProps) {
  const { user, openAuthModal } = useAuth();
  const { showToast } = useToast();
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const active = scoreboard.active;
  const startedOvers = new Set(active.startedOvers);

  // Target the next unstarted 1-based over in the current innings
  let targetOver = active.currentOver + 1;
  if (!startedOvers.has(active.currentOver) && active.currentOver <= oversPerInnings) {
    targetOver = active.currentOver;
  }
  while (startedOvers.has(targetOver) && targetOver <= oversPerInnings) {
    targetOver += 1;
  }
  const hasOpenOver = targetOver <= oversPerInnings;
  const existingForTarget = predictions.find(
    (p) => p.innings === scoreboard.currentInnings && p.over === targetOver,
  );

  const loadPredictions = useCallback(async () => {
    if (!user) {
      setPredictions([]);
      return;
    }
    setLoading(true);
    try {
      const res = await api.getMyPredictions(matchId);
      setPredictions(res.predictions);
    } catch {
      // Non-fatal
    } finally {
      setLoading(false);
    }
  }, [matchId, user]);

  useEffect(() => {
    void loadPredictions();
  }, [loadPredictions, scoreboard.active.completedOvers.length, scoreboard.cycle]);

  const handleSubmit = async () => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!hasOpenOver) return;

    setSubmitting(true);
    try {
      const res = await api.submitPrediction(matchId, {
        innings: scoreboard.currentInnings,
        over: targetOver,
        bucket: selectedBucket,
      });
      setPredictions((prev) => [res.prediction, ...prev]);
      showToast(
        `Locked in "${selectedBucket}" for Innings ${scoreboard.currentInnings}, Over ${targetOver}!`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Prediction rejected', 'error');
      void loadPredictions();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <div className="kb-panel rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm sm:text-base font-bold text-white">
              <Target className="h-4 w-4 text-sky-400" />
              Over Run Prediction
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              10 pts exact bucket • 3 pts adjacent • 0 pts otherwise. Locks as soon as the over starts.
            </p>
          </div>
          {hasOpenOver ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
              <Sparkles className="h-3 w-3" />
              OPEN: INN {scoreboard.currentInnings} • OVER {targetOver}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-300">
              <Lock className="h-3 w-3" />
              INNINGS CLOSED
            </span>
          )}
        </div>

        <div className="mt-4">
          {!user ? (
            <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-4 text-center">
              <p className="text-xs text-slate-300">Log in to predict runs for Over {targetOver} and compete live.</p>
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="mt-2.5 rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
              >
                Log in to Predict
              </button>
            </div>
          ) : existingForTarget ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
              <div className="flex items-center gap-2 text-sm text-emerald-100">
                <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                <span>
                  Prediction locked for <strong>Innings {existingForTarget.innings}, Over {existingForTarget.over}</strong>:{' '}
                  <strong className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-300">
                    {existingForTarget.bucket} runs
                  </strong>
                </span>
              </div>
              <span className="text-xs text-emerald-300/80">Scoring when over completes</span>
            </div>
          ) : hasOpenOver ? (
            <>
              <div className="grid grid-cols-3 gap-2.5" role="radiogroup" aria-label="Run bucket selection">
                {BUCKETS.map((b) => {
                  const selected = selectedBucket === b.value;
                  return (
                    <button
                      key={b.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedBucket(b.value)}
                      className={`rounded-xl border p-3 text-left transition ${
                        selected
                          ? 'border-sky-400 bg-sky-500/15 ring-1 ring-sky-400/50'
                          : 'border-white/10 bg-slate-950/50 hover:border-white/25'
                      }`}
                    >
                      <div className="text-sm font-extrabold text-white tabular-nums">{b.label}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400 hidden sm:block">{b.desc}</div>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
                className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Submit Prediction for Over {targetOver}
              </button>
            </>
          ) : (
            <div className="text-xs text-slate-400">All overs in this innings have begun.</div>
          )}
        </div>
      </div>

      {/* User Prediction History */}
      {user && (
        <div className="kb-panel rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Your Predictions (Current Match)
            </h4>
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
          </div>
          {predictions.length === 0 ? (
            <p className="text-xs text-slate-500">No predictions submitted yet for this match cycle.</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1 kb-scroll">
              {predictions.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/50 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="font-bold text-slate-200">
                      Inn {p.innings} • Ov {p.over}
                    </span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-semibold text-sky-300">
                      Pick: {p.bucket}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    {p.status === 'scored' ? (
                      <>
                        <span className="text-slate-400">
                          Actual: <strong className="text-white">{p.actualRuns}</strong> ({p.actualBucket})
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-bold ${
                            p.points === 10
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : p.points === 3
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-700 text-slate-300'
                          }`}
                        >
                          +{p.points}
                        </span>
                      </>
                    ) : (
                      <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-medium text-sky-300">
                        Pending
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
