import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  ClipboardList,
  MessageSquare,
  Target,
  Trophy,
  AlertCircle,
} from 'lucide-react';
import { AdminControls } from './components/AdminControls';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { BallTimeline } from './components/BallTimeline';
import { FanChatPanel } from './components/FanChatPanel';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { MatchList } from './components/MatchList';
import { Navbar } from './components/Navbar';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ScorecardTable } from './components/ScorecardTable';
import { ScoreHeader } from './components/ScoreHeader';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { useMatchStream } from './hooks/useMatchStream';
import { ToastProvider } from './hooks/useToast';
import { api } from './lib/api';
import type { MatchSummary } from './types/api';

type TabKey = 'commentary' | 'scorecard' | 'predictions' | 'leaderboard' | 'ask';

const TABS: Array<{ key: TabKey; label: string; icon: typeof Activity }> = [
  { key: 'commentary', label: 'Ball-by-Ball', icon: Activity },
  { key: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { key: 'predictions', label: 'Predict', icon: Target },
  { key: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { key: 'ask', label: 'Ask AI', icon: Bot },
];

function Dashboard() {
  const { user } = useAuth();
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [activeMatchId, setActiveMatchId] = useState('demo');
  const [activeTab, setActiveTab] = useState<TabKey>('commentary');
  const [summaryHighlights, setSummaryHighlights] = useState<string[]>([]);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);

  const stream = useMatchStream(activeMatchId);

  useEffect(() => {
    api
      .getMatches()
      .then((res) => {
        setMatches(res.matches);
        if (res.matches.length > 0 && !res.matches.some((m) => m.matchId === activeMatchId)) {
          setActiveMatchId(res.matches[0].matchId);
        }
      })
      .catch(() => {
        // Ignore; useMatchStream handles error/offline cache
      });
  }, [activeMatchId]);

  useEffect(() => {
    if (!stream.scoreboard || stream.scoreboard.active.totalDeliveries === 0) return;
    let cancelled = false;
    api
      .getSummary(activeMatchId)
      .then((res) => {
        if (!cancelled) setSummaryHighlights(res.highlights);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeMatchId, Math.floor((stream.scoreboard?.active.legalBalls ?? 0) / 6)]);

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100">
      <Navbar
        connectionState={stream.connectionState}
        reconnectAttempt={stream.reconnectAttempt}
        onSelectHome={() => {
          setActiveMatchId('demo');
          setActiveTab('commentary');
        }}
      />

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6 space-y-5">
        <MatchList
          matches={matches}
          activeMatchId={activeMatchId}
          onSelectMatch={(id) => {
            setActiveMatchId(id);
            setActiveTab('commentary');
          }}
        />

        {stream.loading && !stream.scoreboard ? (
          <div className="space-y-4" aria-busy="true">
            <div className="h-56 animate-pulse rounded-2xl bg-white/5 border border-white/10" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 h-96 animate-pulse rounded-2xl bg-white/5" />
              <div className="lg:col-span-4 h-96 animate-pulse rounded-2xl bg-white/5" />
            </div>
          </div>
        ) : stream.error && !stream.scoreboard ? (
          <div className="kb-panel rounded-2xl p-8 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-rose-400" />
            <h2 className="mt-3 text-base font-bold text-white">Unable to connect to match feed</h2>
            <p className="mt-1 text-sm text-slate-400">{stream.error}</p>
            <button
              type="button"
              onClick={() => void stream.refreshMatch()}
              className="mt-4 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Retry
            </button>
          </div>
        ) : stream.match && stream.scoreboard ? (
          <>
            <ScoreHeader
              match={stream.match}
              scoreboard={stream.scoreboard}
              isStaleOffline={stream.isStaleOffline}
              cachedAt={stream.cachedAt}
              lastSeq={stream.lastSeq}
              summaryHighlights={summaryHighlights}
            />

            <AdminControls matchId={activeMatchId} />

            {/* Desktop & Mobile Split Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Main Left Column */}
              <div className="lg:col-span-8 space-y-4">
                <div
                  className="flex gap-1.5 overflow-x-auto rounded-xl border border-white/10 bg-slate-950/60 p-1 kb-scroll"
                  role="tablist"
                  aria-label="Match sections"
                >
                  {TABS.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.key && !mobileChatOpen;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setMobileChatOpen(false);
                          setActiveTab(tab.key);
                        }}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                          active
                            ? 'bg-sky-500 text-slate-950 shadow-sm'
                            : 'text-slate-300 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileChatOpen}
                    onClick={() => setMobileChatOpen(true)}
                    className={`lg:hidden inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                      mobileChatOpen
                        ? 'bg-sky-500 text-slate-950 shadow-sm'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Chat
                  </button>
                </div>

                {/* Mobile Chat View */}
                {mobileChatOpen ? (
                  <div className="lg:hidden">
                    <FanChatPanel matchId={activeMatchId} messages={stream.chatMessages} />
                  </div>
                ) : (
                  <>
                    {activeTab === 'commentary' && (
                      <BallTimeline balls={stream.balls} loading={stream.loading} />
                    )}

                    {activeTab === 'scorecard' && (
                      <div className="space-y-4">
                        <ScorecardTable
                          innings={stream.scoreboard.active}
                          title={`Current Innings — ${stream.scoreboard.battingTeam}`}
                        />
                        {stream.scoreboard.innings2 && (
                          <ScorecardTable
                            innings={stream.scoreboard.innings1}
                            title={`1st Innings Summary`}
                          />
                        )}
                      </div>
                    )}

                    {activeTab === 'predictions' && (
                      <PredictionsPanel
                        matchId={activeMatchId}
                        oversPerInnings={stream.match.oversPerInnings}
                        scoreboard={stream.scoreboard}
                      />
                    )}

                    {activeTab === 'leaderboard' && (
                      <LeaderboardPanel
                        entries={stream.leaderboard}
                        currentUserId={user?.id}
                      />
                    )}

                    {activeTab === 'ask' && <AskMatchPanel matchId={activeMatchId} />}
                  </>
                )}
              </div>

              {/* Right Sidebar (Always Visible Live Fan Chat on Desktop) */}
              <aside className="hidden lg:block lg:col-span-4 space-y-4 sticky top-20">
                <FanChatPanel matchId={activeMatchId} messages={stream.chatMessages} />
              </aside>
            </div>
          </>
        ) : null}
      </main>

      <AuthModal />
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Dashboard />
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
