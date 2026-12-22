import { Router } from 'express';
import multer from 'multer';
import { hasRequiredPermission } from '../../utils/check-permission';
import { validateAuthToken } from '../authentication/auth.middleware';
import { OnboardingController } from './onboarding.controller';
import {
  validateCreateOnboarding,
  validateEmployeeIdParam,
  validateOnboardingIdParam,
  validateUpdateOnboarding,
} from './onboarding.validators';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
});

router.post(
  '/',
  validateAuthToken,
  hasRequiredPermission('MANAGE_ONBOARDING'),
  upload.single('file'),
  validateCreateOnboarding,
  OnboardingController.create,
);
router.get('/', validateAuthToken, hasRequiredPermission('MANAGE_ONBOARDING'), OnboardingController.getAll);
router.get('/employee/:employeeId', validateAuthToken, validateEmployeeIdParam, OnboardingController.getByEmployee);
router.get('/:id/content', validateAuthToken, validateOnboardingIdParam, OnboardingController.download);
router.get('/:id', validateAuthToken, validateOnboardingIdParam, OnboardingController.getById);
router.patch(
  '/:id',
  validateAuthToken,
  hasRequiredPermission('MANAGE_ONBOARDING'),
  validateOnboardingIdParam,
  validateUpdateOnboarding,
  OnboardingController.update,
);
router.delete(
  '/:id',
  validateAuthToken,
  hasRequiredPermission('MANAGE_ONBOARDING'),
  validateOnboardingIdParam,
  OnboardingController.delete,
);

export { router as onboardingRoutes };
