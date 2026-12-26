import type { ExtraType, IBall, IWicketInfo } from '../db/models/Ball.js';

export interface BallLike {
  matchId: string;
  cycle: number;
  innings: number;
  seq: number;
  over: number;
  ball: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  batterRuns: number;
  extras: number;
  totalRuns: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicket: IWicketInfo | null;
  isLegal: boolean;
  commentary?: string;
  commentarySource?: 'ai' | 'fallback';
  timestamp: Date | string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
  onStrike: boolean;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface InningsScoreboard {
  innings: number;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  totalDeliveries: number;
  overs: string; // Cricket notation e.g. "10.3"
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  currentOver: number; // 1-based over currently in progress (or next over if previous just completed)
  currentOverLegalBalls: number;
  currentOverDeliveries: BallLike[];
  overRuns: Record<number, number>;
  completedOvers: number[];
  startedOvers: number[];
  batters: BatterStats[];
  bowlers: BowlerStats[];
  activeStriker: string | null;
  activeNonStriker: string | null;
  activeBowler: string | null;
  lastBall: BallLike | null;
}

export interface MatchScoreboard {
  matchId: string;
  cycle: number;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  status: string;
  target: number | null;
  requiredRuns: number | null;
  requiredRunRate: number | null;
  ballsRemaining: number | null;
  innings1: InningsScoreboard;
  innings2: InningsScoreboard | null;
  active: InningsScoreboard;
  recentBalls: BallLike[];
  lastSeq: number;
}

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function getBallShortLabel(ball: Pick<BallLike, 'isWicket' | 'extraType' | 'batterRuns' | 'extras' | 'totalRuns'>): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.extras > 1 ? `${ball.extras}Wd` : 'Wd';
  if (ball.extraType === 'noball') return ball.batterRuns > 0 ? `${ball.batterRuns}+Nb` : 'Nb';
  if (ball.extraType === 'bye') return `${ball.extras}B`;
  if (ball.extraType === 'legbye') return `${ball.extras}Lb`;
  return String(ball.batterRuns);
}

export function serializeBall(ball: IBall | BallLike): BallLike {
  const obj = typeof (ball as IBall).toObject === 'function' ? (ball as IBall).toObject() : ball;
  return {
    matchId: obj.matchId,
    cycle: obj.cycle ?? 1,
    innings: obj.innings,
    seq: obj.seq,
    over: obj.over,
    ball: obj.ball,
    batter: obj.batter,
    nonStriker: obj.nonStriker ?? '',
    bowler: obj.bowler,
    batterRuns: obj.batterRuns,
    extras: obj.extras,
    totalRuns: obj.totalRuns,
    extraType: obj.extraType,
    isWicket: obj.isWicket,
    wicket: obj.wicket ?? null,
    isLegal: obj.isLegal,
    commentary: obj.commentary || '',
    commentarySource: obj.commentarySource,
    timestamp:
      obj.timestamp instanceof Date ? obj.timestamp.toISOString() : new Date(obj.timestamp).toISOString(),
  };
}

function formatDismissal(wicket: IWicketInfo, bowler: string): string {
  switch (wicket.type) {
    case 'bowled':
      return `b ${bowler}`;
    case 'lbw':
      return `lbw b ${bowler}`;
    case 'caught':
      return wicket.fielder ? `c ${wicket.fielder} b ${bowler}` : `c & b ${bowler}`;
    case 'stumped':
      return wicket.fielder ? `st ${wicket.fielder} b ${bowler}` : `st b ${bowler}`;
    case 'runout':
      return wicket.fielder ? `run out (${wicket.fielder})` : 'run out';
    case 'hitwicket':
      return `hit wicket b ${bowler}`;
    default:
      return `out b ${bowler}`;
  }
}

export function computeInningsScoreboard(
  innings: number,
  balls: BallLike[],
  oversPerInnings = 20,
): InningsScoreboard {
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let wides = 0;
  let noBalls = 0;
  let byes = 0;
  let legByes = 0;

  const overRuns: Record<number, number> = {};
  const overLegalCount = new Map<number, number>();
  const startedOverSet = new Set<number>();

  const batterMap = new Map<
    string,
    { runs: number; balls: number; fours: number; sixes: number; isOut: boolean; dismissal: string | null }
  >();
  const bowlerMap = new Map<
    string,
    { legalBalls: number; runsConceded: number; wickets: number; wides: number; noBalls: number }
  >();

  const ensureBatter = (name: string) => {
    if (!batterMap.has(name)) {
      batterMap.set(name, { runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false, dismissal: null });
    }
    return batterMap.get(name)!;
  };

  const ensureBowler = (name: string) => {
    if (!bowlerMap.has(name)) {
      bowlerMap.set(name, { legalBalls: 0, runsConceded: 0, wickets: 0, wides: 0, noBalls: 0 });
    }
    return bowlerMap.get(name)!;
  };

  for (const b of sorted) {
    totalRuns += b.totalRuns;
    startedOverSet.add(b.over);
    overRuns[b.over] = (overRuns[b.over] ?? 0) + b.totalRuns;

    if (b.isLegal) {
      legalBalls += 1;
      overLegalCount.set(b.over, (overLegalCount.get(b.over) ?? 0) + 1);
    }

    if (b.extraType === 'wide') wides += b.extras;
    if (b.extraType === 'noball') noBalls += b.extras;
    if (b.extraType === 'bye') byes += b.extras;
    if (b.extraType === 'legbye') legByes += b.extras;

    const bat = ensureBatter(b.batter);
    if (b.nonStriker) ensureBatter(b.nonStriker);
    bat.runs += b.batterRuns;
    // Wides do not count as a ball faced by the batter; no-balls do
    if (b.extraType !== 'wide') {
      bat.balls += 1;
    }
    if (b.batterRuns === 4) bat.fours += 1;
    if (b.batterRuns === 6) bat.sixes += 1;

    const bowl = ensureBowler(b.bowler);
    if (b.isLegal) bowl.legalBalls += 1;
    if (b.extraType === 'wide') {
      bowl.wides += 1;
      bowl.runsConceded += b.totalRuns;
    } else if (b.extraType === 'noball') {
      bowl.noBalls += 1;
      bowl.runsConceded += b.totalRuns;
    } else if (b.extraType === 'bye' || b.extraType === 'legbye') {
      // Byes and leg byes are not charged against the bowler
    } else {
      bowl.runsConceded += b.totalRuns;
    }

    if (b.isWicket) {
      wickets += 1;
      const playerOut = b.wicket?.playerOut || b.batter;
      const outBatter = ensureBatter(playerOut);
      outBatter.isOut = true;
      outBatter.dismissal = b.wicket ? formatDismissal(b.wicket, b.bowler) : `out b ${b.bowler}`;
      if (b.wicket?.type !== 'runout') {
        bowl.wickets += 1;
      }
    }
  }

  const completedOvers = Array.from(overLegalCount.entries())
    .filter(([, count]) => count >= 6)
    .map(([ov]) => ov)
    .sort((a, b) => a - b);

  const startedOvers = Array.from(startedOverSet).sort((a, b) => a - b);

  const currentOverLegalBalls = legalBalls % 6;
  const completedCount = Math.floor(legalBalls / 6);
  const lastBall = sorted.length > 0 ? sorted[sorted.length - 1] : null;

  let currentOver = completedCount + 1;
  if (legalBalls >= oversPerInnings * 6) {
    currentOver = oversPerInnings;
  }

  const currentOverDeliveries = sorted.filter((b) => b.over === currentOver);

  // Determine active striker / non-striker / bowler from last ball
  let activeStriker: string | null = lastBall?.batter ?? null;
  let activeNonStriker: string | null = lastBall?.nonStriker || null;
  if (lastBall) {
    const runsThatSwap =
      lastBall.extraType === 'wide'
        ? Math.max(0, lastBall.extras - 1)
        : lastBall.extraType === 'bye' || lastBall.extraType === 'legbye'
          ? lastBall.extras
          : lastBall.batterRuns;
    if (runsThatSwap % 2 === 1) {
      [activeStriker, activeNonStriker] = [activeNonStriker, activeStriker];
    }
    if (lastBall.isLegal && currentOverLegalBalls === 0) {
      [activeStriker, activeNonStriker] = [activeNonStriker, activeStriker];
    }
    if (lastBall.isWicket && lastBall.wicket) {
      if (activeStriker === lastBall.wicket.playerOut) {
        activeStriker = null;
      } else if (activeNonStriker === lastBall.wicket.playerOut) {
        activeNonStriker = null;
      }
    }
  }

  const batters: BatterStats[] = Array.from(batterMap.entries()).map(([name, st]) => ({
    name,
    runs: st.runs,
    balls: st.balls,
    fours: st.fours,
    sixes: st.sixes,
    strikeRate: st.balls > 0 ? Number(((st.runs / st.balls) * 100).toFixed(1)) : 0,
    isOut: st.isOut,
    dismissal: st.dismissal,
    onStrike: name === activeStriker && !st.isOut,
  }));

  const bowlers: BowlerStats[] = Array.from(bowlerMap.entries()).map(([name, st]) => ({
    name,
    legalBalls: st.legalBalls,
    overs: formatOvers(st.legalBalls),
    runsConceded: st.runsConceded,
    wickets: st.wickets,
    wides: st.wides,
    noBalls: st.noBalls,
    economy: calculateRunRate(st.runsConceded, st.legalBalls),
  }));

  return {
    innings,
    totalRuns,
    wickets,
    legalBalls,
    totalDeliveries: sorted.length,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    extras: {
      total: wides + noBalls + byes + legByes,
      wides,
      noBalls,
      byes,
      legByes,
    },
    currentOver,
    currentOverLegalBalls,
    currentOverDeliveries,
    overRuns,
    completedOvers,
    startedOvers,
    batters,
    bowlers,
    activeStriker,
    activeNonStriker,
    activeBowler: lastBall?.bowler ?? null,
    lastBall,
  };
}

export function computeMatchScoreboard(params: {
  matchId: string;
  cycle: number;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  status: string;
  oversPerInnings: number;
  balls: BallLike[];
  lastSeq: number;
}): MatchScoreboard {
  const cycleBalls = params.balls.filter((b) => b.cycle === params.cycle);
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const innings1 = computeInningsScoreboard(1, inn1Balls, params.oversPerInnings);
  const hasInn2 = params.currentInnings === 2 || inn2Balls.length > 0;
  const innings2 = hasInn2
    ? computeInningsScoreboard(2, inn2Balls, params.oversPerInnings)
    : null;

  const active = params.currentInnings === 2 && innings2 ? innings2 : innings1;

  let target: number | null = null;
  let requiredRuns: number | null = null;
  let requiredRunRate: number | null = null;
  let ballsRemaining: number | null = null;

  if (params.currentInnings === 2 && innings2) {
    target = innings1.totalRuns + 1;
    requiredRuns = Math.max(0, target - innings2.totalRuns);
    ballsRemaining = Math.max(0, params.oversPerInnings * 6 - innings2.legalBalls);
    requiredRunRate = ballsRemaining > 0 ? calculateRunRate(requiredRuns, ballsRemaining) : 0;
  }

  const recentBalls = [...cycleBalls].sort((a, b) => b.seq - a.seq).slice(0, 30);

  return {
    matchId: params.matchId,
    cycle: params.cycle,
    currentInnings: params.currentInnings,
    battingTeam: params.battingTeam,
    bowlingTeam: params.bowlingTeam,
    status: params.status,
    target,
    requiredRuns,
    requiredRunRate,
    ballsRemaining,
    innings1,
    innings2,
    active,
    recentBalls,
    lastSeq: params.lastSeq,
  };
}
