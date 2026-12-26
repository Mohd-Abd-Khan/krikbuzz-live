import { Router } from 'express';
import { z } from 'zod';
import { validateBody } from '../middleware/validate.js';
import { askTheMatch } from '../services/ai/askMatch.js';

export const askRouter = Router({ mergeParams: true });

const AskSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Question must be at least 2 characters')
    .max(300, 'Question must be 300 characters or fewer'),
});

// POST /api/matches/:id/ask — strictly grounded match assistant
askRouter.post('/ask', validateBody(AskSchema), async (req, res, next) => {
  try {
    const matchId = (req.params as { id: string }).id.trim();
    const { question } = req.body as z.infer<typeof AskSchema>;

    const result = await askTheMatch(matchId, question);
    res.json({
      answer: result.answer,
      source: result.source,
      provider: result.provider,
      model: result.model,
      evidenceUsed: result.evidenceUsed,
    });
  } catch (err) {
    next(err);
  }
});
