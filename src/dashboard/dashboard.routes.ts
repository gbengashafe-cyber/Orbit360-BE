import { Router } from 'express';
import { validateAuthToken } from '../features/authentication/auth.middleware';
import { hasRequiredPermission } from '../utils/check-permission';
import { DashboardController } from './dashboard.controller';

const router = Router();

router.get('/me', validateAuthToken, DashboardController.getPersonal);
router.get('/', validateAuthToken, hasRequiredPermission('VIEW_HR_ANALYTICS'), DashboardController.getStats);

export { router as dashboardRoutes };
