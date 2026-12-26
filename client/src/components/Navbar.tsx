import { Activity, LogOut, ShieldCheck, User as UserIcon, Wifi, WifiOff, RefreshCw } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import type { ConnectionState } from '../lib/wsClient';

interface NavbarProps {
  connectionState: ConnectionState;
  reconnectAttempt: number;
  onSelectHome: () => void;
}

export function Navbar({ connectionState, reconnectAttempt, onSelectHome }: NavbarProps) {
  const { user, logout, openAuthModal } = useAuth();

  const connMeta = {
    live: {
      label: 'Live Feed',
      classes: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
      icon: Wifi,
      dot: 'bg-emerald-400 kb-live-dot',
    },
    connecting: {
      label: 'Connecting',
      classes: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
      icon: RefreshCw,
      dot: 'bg-sky-400 animate-pulse',
    },
    reconnecting: {
      label: `Reconnecting${reconnectAttempt > 0 ? ` (${reconnectAttempt})` : ''}`,
      classes: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
      icon: RefreshCw,
      dot: 'bg-amber-400 animate-pulse',
    },
    offline: {
      label: 'Offline',
      classes: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
      icon: WifiOff,
      dot: 'bg-rose-400',
    },
  }[connectionState];

  const ConnIcon = connMeta.icon;

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#070b14]/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <button
          type="button"
          onClick={onSelectHome}
          className="flex items-center gap-2.5 text-left group focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-lg"
          aria-label="Krikbuzz Live home"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-emerald-500 shadow-lg shadow-sky-500/20">
            <Activity className="h-5 w-5 text-slate-950 stroke-[2.5]" />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5 text-base font-extrabold tracking-tight text-white">
              Krikbuzz <span className="text-sky-400">Live</span>
            </div>
            <div className="hidden sm:block text-[11px] font-medium text-slate-400">
              Real-Time Match Centre
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <div
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${connMeta.classes}`}
            role="status"
            aria-live="polite"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${connMeta.dot}`} />
            <ConnIcon
              className={`h-3.5 w-3.5 ${connectionState === 'reconnecting' || connectionState === 'connecting' ? 'animate-spin' : ''}`}
            />
            <span className="hidden xs:inline sm:inline">{connMeta.label}</span>
          </div>

          {user ? (
            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs">
                {user.role === 'admin' ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <UserIcon className="h-3.5 w-3.5 text-sky-400" />
                )}
                <span className="font-medium text-slate-100 max-w-[140px] truncate">
                  {user.name}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    user.role === 'admin'
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-sky-500/15 text-sky-300'
                  }`}
                >
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
                aria-label="Log out"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10 hover:text-white"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => openAuthModal('signup')}
                className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
              >
                Sign up
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
