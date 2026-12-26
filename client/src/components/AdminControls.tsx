import { useState } from 'react';
import { ShieldCheck, Play, Loader2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { api } from '../lib/api';

interface AdminControlsProps {
  matchId: string;
}

export function AdminControls({ matchId }: AdminControlsProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  if (!user || user.role !== 'admin') return null;

  const trigger = async (label: string, payload?: Parameters<typeof api.simulateBall>[1]) => {
    setBusy(true);
    try {
      await api.simulateBall(matchId, payload);
      showToast(`Simulated ${label}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Simulation failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kb-panel rounded-2xl p-4 border-amber-500/25 bg-amber-500/[0.04]">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
          <ShieldCheck className="h-4 w-4" />
          Admin Simulation Controls
        </div>
        {busy && <Loader2 className="h-4 w-4 animate-spin text-amber-300" />}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void trigger('random ball')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" /> Next Ball
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void trigger('FOUR', { batterRuns: 4, extraType: 'none' })}
          className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
        >
          +4 Boundary
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void trigger('SIX', { batterRuns: 6, extraType: 'none' })}
          className="rounded-lg border border-violet-500/35 bg-violet-500/15 px-3 py-1.5 text-xs font-semibold text-violet-300 hover:bg-violet-500/25 disabled:opacity-50"
        >
          +6 Maximum
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void trigger('WICKET', { isWicket: true, wicketType: 'caught' })}
          className="rounded-lg border border-rose-500/35 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
        >
          Wicket
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void trigger('Wide', { extraType: 'wide', extras: 1, batterRuns: 0 })}
          className="rounded-lg border border-amber-500/35 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
        >
          Wide
        </button>
      </div>
    </div>
  );
}
