import { emailService } from '../../utils/email.service';
import { logger } from '../../utils/logger';
import { Employee } from '../employee/employee.model';
import { Exit } from './exit.model';
import { ExitDecisionService } from './exit-decision.service';
import { db } from '../../db';
import { exitAccountDeactivationService } from './exit-account-deactivation.provider';

export const exitDecisionService = new ExitDecisionService(
  Exit,
  Employee,
  emailService,
  logger,
  db,
  exitAccountDeactivationService,
);
