import bcrypt from 'bcryptjs';
import config from 'config';
import { AuditLog } from '../../audit-log/audit-log.model';
import { db } from '../../db';
import { User } from '../users/user.model';
import { authenticateLDAPS } from './auth.utils';
import { LoginAttemptService } from './login-attempt.service';

export const loginAttemptService = new LoginAttemptService(
  db,
  User,
  AuditLog,
  bcrypt.compare,
  authenticateLDAPS,
  config.get<number>('authentication.maxFailedLoginAttempts'),
);
