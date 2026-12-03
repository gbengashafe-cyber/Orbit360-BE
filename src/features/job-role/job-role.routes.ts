import { Router } from 'express';
import { isAdmin } from '../../utils/check-permission';
import { validateAuthToken } from '../authentication/auth.middleware';
import { JobRoleController } from './job-role.controller';
import { jobRolePermissionController } from './job-role-permission.provider';
import { jobRoleChangeController } from './job-role-change.provider';

const router = Router();

router.use(validateAuthToken);

router.get('/', JobRoleController.getAll);
router.get('/permissions', isAdmin, jobRolePermissionController.list);
router.get('/manage', isAdmin, JobRoleController.getAllForManagement);
router.get('/change-requests', isAdmin, jobRoleChangeController.list);
router.post('/change-requests', isAdmin, jobRoleChangeController.create);
router.post('/change-requests/:id/approval', isAdmin, jobRoleChangeController.approve);
router.post('/change-requests/:id/rejection', isAdmin, jobRoleChangeController.reject);
router.post('/:id/change-requests', isAdmin, jobRoleChangeController.update);
router.get('/:id', JobRoleController.getById);

router.use(isAdmin);

router.post('/', jobRoleChangeController.create);
router.put('/:id', jobRoleChangeController.update);

export { router as jobRoleRoutes };
