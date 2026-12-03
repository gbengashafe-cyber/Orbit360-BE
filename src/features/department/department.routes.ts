import { Router } from 'express';
import { validateAuthToken } from '../authentication/auth.middleware';
import { isAdmin } from '../../utils/check-permission';
import { departmentChangeController } from './department-change.provider';
import { DepartmentController } from './department.controller';

const router = Router();

router.use(validateAuthToken);

router.get('/', DepartmentController.getAll);
router.get('/manage', isAdmin, DepartmentController.getAllForManagement);
router.get('/change-requests', isAdmin, departmentChangeController.list);
router.post('/change-requests', isAdmin, departmentChangeController.create);
router.post('/change-requests/:id/approval', isAdmin, departmentChangeController.approve);
router.post('/change-requests/:id/rejection', isAdmin, departmentChangeController.reject);
router.post('/:id/change-requests', isAdmin, departmentChangeController.update);
router.get('/:id/employees', DepartmentController.getDepartmentEmployees);
router.get('/:id/job-roles', DepartmentController.getDepartmentJobRoles);
router.get('/:id', DepartmentController.getById);

export { router as departmentRoutes };
