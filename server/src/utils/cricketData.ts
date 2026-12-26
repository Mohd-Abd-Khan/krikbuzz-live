import type { ITeamInfo } from '../db/models/Match.js';

export const DEMO_MATCH_ID = 'demo';

export const DEMO_TEAM_A: ITeamInfo = {
  name: 'Mumbai Mavericks',
  shortName: 'MUM',
  color: '#38bdf8',
  squad: [
    'Aarav Sharma',
    'Rohan Kulkarni',
    'Kabir Verma',
    'Devansh Nair',
    'Ishaan Patel',
    'Nikhil Rao',
    'Karan Deshmukh',
    'Siddharth Joshi',
    'Vikram Yadav',
    'Arjun Malhotra',
    'Tanmay Iyer',
  ],
};

export const DEMO_TEAM_B: ITeamInfo = {
  name: 'Bengaluru Titans',
  shortName: 'BLR',
  color: '#f97316',
  squad: [
    'Varun Reddy',
    'Raghav Menon',
    'Aditya Shetty',
    'Pranav Gowda',
    'Harsh Gupta',
    'Sameer Khan',
    'Ritesh Bhat',
    'Anirudh Rao',
    'Zaid Siddiqui',
    'Kunal Verma',
    'Surya Krishnan',
  ],
};

export const DEMO_MATCH_SEED = {
  matchId: DEMO_MATCH_ID,
  title: 'Mumbai Mavericks vs Bengaluru Titans',
  series: 'Krikbuzz Live Showcase T20',
  venue: 'Coastal Arena, Mumbai',
  format: 'T20',
  oversPerInnings: 20,
  teamA: DEMO_TEAM_A,
  teamB: DEMO_TEAM_B,
  status: 'live' as const,
  cycle: 1,
  currentInnings: 1,
  battingTeam: DEMO_TEAM_A.name,
  bowlingTeam: DEMO_TEAM_B.name,
  toss: 'Mumbai Mavericks won the toss and elected to bat first',
  statusNote: 'Live demo stream running continuously',
};

export function pickBowlers(squad: string[]): string[] {
  // Use the last 5 players as the bowling attack for realism
  return squad.slice(Math.max(0, squad.length - 5));
}
