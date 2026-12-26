import mongoose, { Schema } from 'mongoose';

export interface ICounter {
  _id: string;
  seq: number;
}

const CounterSchema = new Schema<ICounter>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { versionKey: false },
);

export const CounterModel =
  (mongoose.models.Counter as mongoose.Model<ICounter> | undefined) ||
  mongoose.model<ICounter>('Counter', CounterSchema);

export async function getNextSequence(matchId: string): Promise<number> {
  const updated = await CounterModel.findOneAndUpdate(
    { _id: `ball:${matchId}` },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true },
  ).lean();
  return updated.seq;
}
