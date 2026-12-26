import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { UserModel } from '../db/models/User.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { authRateLimitMiddleware } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';

export const authRouter = Router();

// Strictly pick only email, password, name — client-supplied role is intentionally ignored.
const SignupSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address').max(120),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(128, 'Password is too long'),
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(60, 'Name must be at most 60 characters'),
});

const LoginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address').max(120),
  password: z.string().min(1, 'Password is required').max(128),
});

authRouter.post('/signup', authRateLimitMiddleware, validateBody(SignupSchema), async (req, res, next) => {
  try {
    const { email, password, name } = req.body as z.infer<typeof SignupSchema>;
    const normalizedEmail = email.toLowerCase();

    const existing = await UserModel.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Public signup ALWAYS assigns role='fan' regardless of any extra fields in request body
    const created = await UserModel.create({
      email: normalizedEmail,
      passwordHash,
      name,
      role: 'fan',
    });

    const user = {
      id: created._id.toString(),
      email: created.email,
      name: created.name,
      role: 'fan' as const,
    };
    const token = signToken(user);

    res.status(201).json({ token, user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authRateLimitMiddleware, validateBody(LoginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof LoginSchema>;
    const normalizedEmail = email.toLowerCase();

    const userDoc = await UserModel.findOne({ email: normalizedEmail }).lean();
    if (!userDoc) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const valid = await bcrypt.compare(password, userDoc.passwordHash);
    if (!valid) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const user = {
      id: userDoc._id.toString(),
      email: userDoc.email,
      name: userDoc.name,
      role: userDoc.role,
    };
    const token = signToken(user);

    res.json({ token, user });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});
