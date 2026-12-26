import mongoose, { type Document, Schema } from 'mongoose';

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'runout' | 'stumped' | 'hitwicket';

export interface IWicketInfo {
  playerOut: string;
  type: WicketType;
  fielder?: string;
}

export interface IBall extends Document {
  matchId: string;
  cycle: number;
  innings: number;
  seq: number;
  over: number; // 1-based over number
  ball: number; // 1-based legal ball index within the over (or delivery index for illegal balls)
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
  timestamp: Date;
}

const WicketSchema = new Schema<IWicketInfo>(
  {
    playerOut: { type: String, required: true },
    type: {
      type: String,
      enum: ['bowled', 'caught', 'lbw', 'runout', 'stumped', 'hitwicket'],
      required: true,
    },
    fielder: { type: String },
  },
  { _id: false },
);

const BallSchema = new Schema<IBall>(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, default: 1, index: true },
    innings: { type: Number, required: true, min: 1, max: 2 },
    seq: { type: Number, required: true, min: 1 },
    over: { type: Number, required: true, min: 1 },
    ball: { type: Number, required: true, min: 1 },
    batter: { type: String, required: true },
    nonStriker: { type: String, required: true, default: '' },
    bowler: { type: String, required: true },
    batterRuns: { type: Number, required: true, min: 0, max: 6 },
    extras: { type: Number, required: true, min: 0, default: 0 },
    totalRuns: { type: Number, required: true, min: 0 },
    extraType: {
      type: String,
      enum: ['none', 'wide', 'noball', 'bye', 'legbye'],
      default: 'none',
      required: true,
    },
    isWicket: { type: Boolean, required: true, default: false },
    wicket: { type: WicketSchema, default: null },
    isLegal: { type: Boolean, required: true, default: true },
    commentary: { type: String, default: '' },
    commentarySource: { type: String, enum: ['ai', 'fallback'] },
    timestamp: { type: Date, required: true, default: Date.now },
  },
  {
    versionKey: false,
  },
);

BallSchema.index({ matchId: 1, seq: 1 }, { unique: true });
BallSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1, seq: 1 });

export const BallModel =
  (mongoose.models.Ball as mongoose.Model<IBall> | undefined) ||
  mongoose.model<IBall>('Ball', BallSchema);
