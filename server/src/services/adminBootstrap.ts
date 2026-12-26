import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { UserModel } from '../db/models/User.js';
import { logger } from '../utils/logger.js';

export async function bootstrapAdminAccount(): Promise<void> {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
    logger.info(
      'Admin bootstrap skipped (set ADMIN_EMAIL and ADMIN_PASSWORD to provision an admin account).',
    );
    return;
  }

  const normalizedEmail = env.ADMIN_EMAIL.toLowerCase().trim();
  const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, 12);

  const existing = await UserModel.findOne({ email: normalizedEmail });
  if (existing) {
    let changed = false;
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      changed = true;
    }
    const samePassword = await bcrypt.compare(env.ADMIN_PASSWORD, existing.passwordHash);
    if (!samePassword) {
      existing.passwordHash = passwordHash;
      changed = true;
    }
    if (changed) {
      await existing.save();
      logger.info('Bootstrapped admin account updated', { email: normalizedEmail });
    } else {
      logger.info('Bootstrapped admin account already present', { email: normalizedEmail });
    }
    return;
  }

  await UserModel.create({
    email: normalizedEmail,
    passwordHash,
    name: env.ADMIN_NAME,
    role: 'admin',
  });
  logger.info('Bootstrapped admin account created', { email: normalizedEmail });
}
