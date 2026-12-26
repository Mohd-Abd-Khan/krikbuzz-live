import mongoose, { type Document, Schema } from 'mongoose';

export interface IChatMessage extends Document {
  matchId: string;
  userId: string;
  userName: string;
  userRole: 'fan' | 'admin';
  text: string;
  moderatedBy: 'ai' | 'fallback';
  createdAt: Date;
}

const ChatMessageSchema = new Schema<IChatMessage>(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    userName: { type: String, required: true },
    userRole: { type: String, enum: ['fan', 'admin'], default: 'fan' },
    text: { type: String, required: true, maxlength: 500 },
    moderatedBy: { type: String, enum: ['ai', 'fallback'], default: 'fallback' },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

ChatMessageSchema.index({ matchId: 1, createdAt: -1 });

export const ChatMessageModel =
  (mongoose.models.ChatMessage as mongoose.Model<IChatMessage> | undefined) ||
  mongoose.model<IChatMessage>('ChatMessage', ChatMessageSchema);
