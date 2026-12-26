import mongoose, { type Document, Schema } from 'mongoose';

export type MatchStatus = 'live' | 'innings_break' | 'completed' | 'upcoming';

export interface ITeamInfo {
  name: string;
  shortName: string;
  color: string;
  squad: string[];
}

export interface IMatch extends Document {
  matchId: string;
  title: string;
  series: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  teamA: ITeamInfo;
  teamB: ITeamInfo;
  status: MatchStatus;
  cycle: number;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  lastSeq: number;
  toss: string;
  statusNote: string;
  createdAt: Date;
  updatedAt: Date;
}

const TeamSchema = new Schema<ITeamInfo>(
  {
    name: { type: String, required: true },
    shortName: { type: String, required: true },
    color: { type: String, required: true, default: '#0ea5e9' },
    squad: { type: [String], required: true, default: [] },
  },
  { _id: false },
);

const MatchSchema = new Schema<IMatch>(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    title: { type: String, required: true },
    series: { type: String, required: true, default: 'Krikbuzz Live Showcase' },
    venue: { type: String, required: true, default: 'National Stadium' },
    format: { type: String, required: true, default: 'T20' },
    oversPerInnings: { type: Number, required: true, default: 20, min: 1, max: 50 },
    teamA: { type: TeamSchema, required: true },
    teamB: { type: TeamSchema, required: true },
    status: {
      type: String,
      enum: ['live', 'innings_break', 'completed', 'upcoming'],
      default: 'live',
      index: true,
    },
    cycle: { type: Number, required: true, default: 1, min: 1 },
    currentInnings: { type: Number, required: true, default: 1, min: 1, max: 2 },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    lastSeq: { type: Number, required: true, default: 0 },
    toss: { type: String, default: '' },
    statusNote: { type: String, default: '' },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

export const MatchModel =
  (mongoose.models.Match as mongoose.Model<IMatch> | undefined) ||
  mongoose.model<IMatch>('Match', MatchSchema);
