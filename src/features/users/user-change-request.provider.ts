import { env } from '../../config/env';
import { passwordSetupService } from '../authentication/password-setup.provider';
import { AuditLog } from '../../audit-log/audit-log.model';
import { db } from '../../db';
import { UserChangeRequestController } from './user-change-request.controller';
import { UserChangeRequest } from './user-change-request.model';
import { UserChangeRequestRepository } from './user-change-request.repository';
import { UserChangeRequestService } from './user-change-request.service';
import { User } from './user.model';

const repository = new UserChangeRequestRepository(User, UserChangeRequest, AuditLog);
const service = new UserChangeRequestService(repository, db, {
  local: env.AUTH_METHOD === 'LOCAL',
  issue: passwordSetupService.issue,
  deliver: passwordSetupService.deliver,
});
export const userChangeRequestController = new UserChangeRequestController(service);
