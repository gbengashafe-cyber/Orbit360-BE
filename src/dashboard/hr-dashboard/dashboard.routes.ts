import { Router } from 'express';
import { validateAuthToken } from '../../features/authentication/auth.middleware';
import { hasRequiredPermission, isAdmin } from '../../utils/check-permission';
import { DashboardController } from '../dashboard.controller';
import { HrOrganizationalScopeController } from './hr-organizational-scope.controller';

const router = Router();

router.use(validateAuthToken);

router.get('/scopes', isAdmin, HrOrganizationalScopeController.list);
router.post('/scopes', isAdmin, HrOrganizationalScopeController.grant);
router.patch('/scopes/:id/revoke', isAdmin, HrOrganizationalScopeController.revoke);

router.get('/', hasRequiredPermission('VIEW_HR_ANALYTICS'), DashboardController.getStats);

export { router as hrDashboardRoutes };
