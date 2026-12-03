import { Router } from 'express';
import { validateAuthToken } from '../authentication/auth.middleware';
import { DepartmentController } from './department.controller';

const router = Router();

router.use(validateAuthToken);

router.get('/', DepartmentController.getAll);
router.get('/:id/employees', DepartmentController.getDepartmentEmployees);
router.get('/:id/job-roles', DepartmentController.getDepartmentJobRoles);
router.get('/:id', DepartmentController.getById);

export { router as departmentRoutes };
