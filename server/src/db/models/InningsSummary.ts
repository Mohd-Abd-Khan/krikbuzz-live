import mongoose, { Schema } from 'mongoose';

export interface IInningsSummary {
  matchId: string;
  cycle: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  overs: string;
  runRate: number;
  highlights: string[];
  source: 'ai' | 'fallback';
  provider: string;
  modelName: string;
  createdAt: Date;
}

const InningsSummarySchema = new Schema<IInningsSummary>(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, default: 1 },
    innings: { type: Number, required: true, min: 1, max: 2 },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    totalRuns: { type: Number, required: true },
    wickets: { type: Number, required: true },
    overs: { type: String, required: true },
    runRate: { type: Number, required: true },
    highlights: {
      type: [String],
      required: true,
      validate: {
        validator: (arr: string[]) => Array.isArray(arr) && arr.length === 3,
        message: 'Innings summary must contain exactly 3 highlights.',
      },
    },
    source: { type: String, enum: ['ai', 'fallback'], required: true },
    provider: { type: String, required: true, default: 'deterministic' },
    modelName: { type: String, required: true, default: 'summary-template-v1' },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

InningsSummarySchema.index({ matchId: 1, cycle: 1, innings: 1 }, { unique: true });

export const InningsSummaryModel =
  (mongoose.models.InningsSummary as mongoose.Model<IInningsSummary> | undefined) ||
  mongoose.model<IInningsSummary>('InningsSummary', InningsSummarySchema);
