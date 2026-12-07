import { Router } from 'express';
import { isAdmin } from '../../utils/check-permission';
import { validateAuthToken } from '../authentication/auth.middleware';
import { DepartmentController } from './department.controller';
import { validateCreateDepartment, validateUpdateDepartment } from './department.validators';

const router = Router();

router.use(validateAuthToken);

router.get('/', DepartmentController.getAll);
router.get('/:id/employees', DepartmentController.getDepartmentEmployees);
router.get('/:id/job-roles', DepartmentController.getDepartmentJobRoles);
router.get('/:id', DepartmentController.getById);
router.post('/', isAdmin, validateCreateDepartment, DepartmentController.create);
router.put('/:id', isAdmin, validateUpdateDepartment, DepartmentController.update);
router.delete('/:id', isAdmin, DepartmentController.delete);

export { router as departmentRoutes };
