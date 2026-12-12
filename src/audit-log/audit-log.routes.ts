import { Router } from 'express';
import { validateAuthToken } from '../features/authentication/auth.middleware';
import { hasRequiredPermission } from '../utils/check-permission';
import { auditLogController } from './audit-log.provider';

const router = Router();

router.get('/', validateAuthToken, hasRequiredPermission('VIEW_AUDIT_LOGS'), auditLogController.getMetadata);

export { router as auditLogRoutes };
