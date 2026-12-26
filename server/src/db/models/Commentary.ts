import mongoose, { Schema } from 'mongoose';

export interface ICommentary {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  text: string;
  source: 'ai' | 'fallback';
  provider: string;
  model: string;
  createdAt: Date;
}

const CommentarySchema = new Schema<ICommentary>(
  {
    matchId: { type: String, required: true },
    seq: { type: Number, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    ball: { type: Number, required: true },
    text: { type: String, required: true },
    source: { type: String, enum: ['ai', 'fallback'], required: true },
    provider: { type: String, required: true, default: 'deterministic' },
    model: { type: String, required: true, default: 'template-v1' },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

CommentarySchema.index({ matchId: 1, seq: 1 }, { unique: true });

export const CommentaryModel =
  (mongoose.models.Commentary as mongoose.Model<ICommentary> | undefined) ||
  mongoose.model<ICommentary>('Commentary', CommentarySchema);
