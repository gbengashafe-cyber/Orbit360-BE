import { Router } from 'express';
import { AuthController } from './auth.controller';
import { validateAuthToken } from './auth.middleware';
import { passwordSetupController } from './password-setup.provider';

const router = Router();

// Get current user
router.get('/me', validateAuthToken, AuthController.getCurrentUser);

// Logout
router.post('/logout', AuthController.logout);
router.post('/login', AuthController.login);
router.post('/password-setup/request', passwordSetupController.request);
router.post('/password-setup/complete', passwordSetupController.complete);
router.post('/refresh', AuthController.refreshToken);

export { router as authRoutes };
