import { AuditLog } from '../../audit-log/audit-log.model';
import { db } from '../../db';
import { User } from '../users/user.model';
import { ExitAccountDeactivationService } from './exit-account-deactivation.service';
import { Exit } from './exit.model';
import { logger } from '../../utils/logger';

export const exitAccountDeactivationService = new ExitAccountDeactivationService(db, Exit, User, AuditLog, logger);
