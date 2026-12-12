import { Router } from 'express';
import { isAdmin } from '../../utils/check-permission';
import { validateAuthToken } from '../authentication/auth.middleware';
import { UserController } from './user.controller';
import { userRepository } from './user.repository.provider';
import { UserService } from './user.service';
import { userChangeRequestController } from './user-change-request.provider';

const userService = new UserService(userRepository);
const userController = new UserController(userService);

const router = Router();

router.use([validateAuthToken, isAdmin]);

router.post('/change-requests', userChangeRequestController.submitCreation);
router.get('/change-requests', userChangeRequestController.list);
router.get('/change-requests/:id', userChangeRequestController.getById);
router.post('/change-requests/:id/approval', userChangeRequestController.approve);
router.post('/change-requests/:id/rejection', userChangeRequestController.reject);
router.post('/:id/change-requests', userChangeRequestController.submit);
router.put('/:id', userChangeRequestController.submit);
router.get('/', userController.get);
router.get('/job-roles', userController.getJobRoles);
router.get('/:id', userController.getById);

export { router as userRoutes };
