import { Router } from 'express';
import { z } from 'zod';
import { ChatMessageModel } from '../db/models/ChatMessage.js';
import { MatchModel } from '../db/models/Match.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { chatRateLimitMiddleware } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { moderateChatMessage } from '../services/ai/moderation.js';
import { wsHub } from '../services/wsHub.js';

export const chatRouter = Router({ mergeParams: true });

const ChatSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(300, 'Message must be 300 characters or fewer'),
});

// GET /api/matches/:id/chat — recent chat history
chatRouter.get('/chat', async (req, res, next) => {
  try {
    const matchId = (req.params as { id: string }).id.trim();
    const exists = await MatchModel.exists({ matchId });
    if (!exists) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }

    const messages = await ChatMessageModel.find({ matchId })
      .sort({ createdAt: -1 })
      .limit(80)
      .lean();

    res.json({
      messages: messages.reverse().map((m) => ({
        id: m._id.toString(),
        matchId: m.matchId,
        userId: m.userId,
        userName: m.userName,
        userRole: m.userRole,
        text: m.text,
        moderatedBy: m.moderatedBy,
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/chat — rate-limited, server-moderated, persisted & broadcast
chatRouter.post(
  '/chat',
  requireAuth,
  chatRateLimitMiddleware,
  validateBody(ChatSchema),
  async (req, res, next) => {
    try {
      const matchId = (req.params as { id: string }).id.trim();
      const exists = await MatchModel.exists({ matchId });
      if (!exists) {
        throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
      }

      const { text } = req.body as z.infer<typeof ChatSchema>;
      const moderation = await moderateChatMessage(text);

      if (!moderation.allowed) {
        res.status(422).json({
          error: moderation.reason || 'Message blocked by content moderation.',
          code: 'MODERATION_BLOCKED',
          moderatedBy: moderation.moderatedBy,
        });
        return;
      }

      const saved = await ChatMessageModel.create({
        matchId,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
        text,
        moderatedBy: moderation.moderatedBy,
      });

      const payload = {
        id: saved._id.toString(),
        matchId: saved.matchId,
        userId: saved.userId,
        userName: saved.userName,
        userRole: saved.userRole,
        text: saved.text,
        moderatedBy: saved.moderatedBy,
        createdAt: saved.createdAt.toISOString(),
      };

      wsHub.broadcast(matchId, {
        type: 'chat',
        ...payload,
      });

      res.status(201).json({ message: payload });
    } catch (err) {
      next(err);
    }
  },
);
