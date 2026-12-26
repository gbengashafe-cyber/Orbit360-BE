import { Router } from 'express';
import { validateAuthToken } from '../authentication/auth.middleware';
import { ExitController } from './exit.controller';
import { validateCreateExit, validateEmployeeIdParam, validateExitIdParam } from './exit.validators';
import { hasAnyRequiredPermission, hasRequiredPermission } from '../../utils/check-permission';

const router = Router();

router.use(validateAuthToken);

router.post('/', validateCreateExit, ExitController.create);

router.get('/', hasAnyRequiredPermission(['MANAGE_EXITS', 'APPROVE_EXITS']), ExitController.getAll);

router.get('/employee/:employeeId', validateEmployeeIdParam, ExitController.getByEmployee);

router.get('/:id', validateExitIdParam, ExitController.getById);

router.put('/:id', hasRequiredPermission('MANAGE_EXITS'), validateExitIdParam, ExitController.update);

router.delete('/:id', validateExitIdParam, ExitController.delete);

router.post('/:id/review/approval', hasRequiredPermission('MANAGE_EXITS'), validateExitIdParam, ExitController.approveReview);
router.post('/:id/review/rejection', hasRequiredPermission('MANAGE_EXITS'), validateExitIdParam, ExitController.rejectReview);
router.post('/:id/approval', hasRequiredPermission('APPROVE_EXITS'), validateExitIdParam, ExitController.approve);
router.post('/:id/rejection', hasRequiredPermission('APPROVE_EXITS'), validateExitIdParam, ExitController.reject);

export { router as exitRoutes };
