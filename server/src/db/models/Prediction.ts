import mongoose, { type Document, Schema } from 'mongoose';

export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'pending' | 'scored';

export interface IPrediction extends Document {
  matchId: string;
  cycle: number;
  userId: string;
  userName: string;
  innings: number;
  over: number; // 1-based over number
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number;
  status: PredictionStatus;
  createdAt: Date;
  scoredAt: Date | null;
}

const PredictionSchema = new Schema<IPrediction>(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, default: 1 },
    userId: { type: String, required: true, index: true },
    userName: { type: String, required: true },
    innings: { type: Number, required: true, min: 1, max: 2 },
    over: { type: Number, required: true, min: 1 },
    bucket: {
      type: String,
      enum: ['0-5', '6-10', '11+'],
      required: true,
    },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, enum: ['0-5', '6-10', '11+', null], default: null },
    points: { type: Number, required: true, default: 0 },
    status: {
      type: String,
      enum: ['pending', 'scored'],
      default: 'pending',
      index: true,
    },
    scoredAt: { type: Date, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

// Prevent duplicate predictions per fan per over per innings per match cycle
PredictionSchema.index(
  { matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 },
  { unique: true },
);
PredictionSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1, status: 1 });

export const PredictionModel =
  (mongoose.models.Prediction as mongoose.Model<IPrediction> | undefined) ||
  mongoose.model<IPrediction>('Prediction', PredictionSchema);
