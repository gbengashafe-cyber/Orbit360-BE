import { Router } from 'express';
import { validateAuthToken } from '../authentication/auth.middleware';
import { TrainingRequestController } from './training-request.controller';
import { hasRequiredPermission } from '../../utils/check-permission';

const router = Router();

// Middleware to ensure user is authenticated
router.use(validateAuthToken);

/**
 * POST /api/training-requests
 * Submit a new training request
 * Roles: Employee, Supervisor
 */
router.post('/', TrainingRequestController.submitRequest);

/**
 * GET /api/training-requests
 * Get training requests based on user role
 * - Employee: only their own requests
 * - Supervisor: requests they need to approve
 * - HR: all requests with status filter option
 */
router.get('/', hasRequiredPermission('LIST_TRAINING_REQUESTS'), TrainingRequestController.getRequests);

/**
 * GET /api/training-requests/:id
 * Get specific training request details
 */
router.get('/:id', TrainingRequestController.getRequestById);

router.post('/:id/supervisor/approval', TrainingRequestController.approveSupervisor);
router.post('/:id/supervisor/rejection', TrainingRequestController.rejectSupervisor);

router.post('/:id/hr/approval', hasRequiredPermission('MANAGE_TRAINING_REQUESTS'), TrainingRequestController.approveHr);
router.post('/:id/hr/rejection', hasRequiredPermission('MANAGE_TRAINING_REQUESTS'), TrainingRequestController.rejectHr);

router.post('/:id/final/approval', hasRequiredPermission('APPROVE_TRAINING_REQUESTS'), TrainingRequestController.approveFinal);
router.post('/:id/final/rejection', hasRequiredPermission('APPROVE_TRAINING_REQUESTS'), TrainingRequestController.rejectFinal);

/**
 * DELETE /api/training-requests/:id
 * Delete training request (only if pending)
 */
router.delete('/:id', TrainingRequestController.deleteRequest);

export { router as trainingRequestRoutes };
