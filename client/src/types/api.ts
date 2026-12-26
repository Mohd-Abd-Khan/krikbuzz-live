export type UserRole = 'fan' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface TeamInfo {
  name: string;
  shortName: string;
  color: string;
  squad: string[];
}

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'runout' | 'stumped' | 'hitwicket';
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface WicketInfo {
  playerOut: string;
  type: WicketType;
  fielder?: string;
}

export interface BallRecord {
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
  wicket: WicketInfo | null;
  isLegal: boolean;
  commentary?: string;
  commentarySource?: 'ai' | 'fallback';
  timestamp: string;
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
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  currentOver: number;
  currentOverLegalBalls: number;
  currentOverDeliveries: BallRecord[];
  overRuns: Record<number, number>;
  completedOvers: number[];
  startedOvers: number[];
  batters: BatterStats[];
  bowlers: BowlerStats[];
  activeStriker: string | null;
  activeNonStriker: string | null;
  activeBowler: string | null;
  lastBall: BallRecord | null;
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
  recentBalls: BallRecord[];
  lastSeq: number;
}

export interface MatchSummary {
  matchId: string;
  title: string;
  series: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  teamA: TeamInfo;
  teamB: TeamInfo;
  status: string;
  cycle: number;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  lastSeq: number;
  toss: string;
  statusNote: string;
  aiProvider?: string;
  scoreboard?: MatchScoreboard | null;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number;
  status: 'pending' | 'scored';
  createdAt: string;
  scoredAt: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  userName: string;
  totalPoints: number;
  correctPredictions: number;
  adjacentPredictions: number;
  totalScored: number;
  recentPoints: number[];
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  moderatedBy: 'ai' | 'fallback';
  createdAt: string;
}

export interface CommentaryUpdate {
  seq: number;
  text: string;
  source: 'ai' | 'fallback';
  provider: string;
  model: string;
}

export interface AskResponse {
  answer: string;
  source: 'ai' | 'fallback';
  provider: string;
  model: string;
  evidenceUsed: {
    matchId: string;
    lastSeq: number;
    totalBalls: number;
  };
}
