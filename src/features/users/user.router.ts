import { Router } from 'express';
import { isAdmin } from '../../utils/check-permission';
import { validateAuthToken } from '../authentication/auth.middleware';
import { db } from '../../db';
import { UserController } from './user.controller';
import { userRepository } from './user.repository.provider';
import { UserService } from './user.service';

const userService = new UserService(userRepository, db);
const userController = new UserController(userService);

const router = Router();

router.use([validateAuthToken, isAdmin]);

router.post('/', userController.create);
router.put('/:id', userController.update);
router.get('/', userController.get);
router.get('/job-roles', userController.getJobRoles);
router.get('/:id', userController.getById);

export { router as userRoutes };
