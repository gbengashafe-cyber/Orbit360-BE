import { Router } from 'express';
import { isActive, validateAuthToken } from '../authentication/auth.middleware';
import {
  PERFORMANCE_PERMISSIONS,
  requireCompanyScopedCycleAccess,
  requireCompanyScopedDashboardAccess,
} from './performance.auth';
import { PerformanceDashboardController, GoalController, AppraisalController } from './performance.controller';
import { KpiController } from './kpi.controller';
import { requireKpiCompanyAccess } from './performance.auth';
import {
  validateCreateGoal,
  validateUpdateGoal,
  validateUpdateGoalProgress,
  validateGoalIdParam,
  validateCreateAppraisalCycle,
  validateUpdateAppraisalCycle,
  validateAppraisalCycleIdParam,
  validateSubmitAppraisal,
  validateReviewAppraisal,
  validateUpdateAppraisal,
  validateAppraisalIdParam,
} from './performance.validators';
import { hasRequiredPermission } from '../../utils/check-permission';

const router = Router();

router.use(validateAuthToken, isActive);

router.get(
  '/kpis',
  requireKpiCompanyAccess,
  hasRequiredPermission('VIEW_KPI_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.list,
);
router.get(
  '/kpis/:id',
  requireKpiCompanyAccess,
  hasRequiredPermission('VIEW_KPI_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.detail,
);
router.post(
  '/kpis',
  requireKpiCompanyAccess,
  hasRequiredPermission('MANAGE_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.create,
);
router.put(
  '/kpis/:id/versions/:versionId',
  requireKpiCompanyAccess,
  hasRequiredPermission('MANAGE_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.update,
);
router.post(
  '/kpis/:id/versions/:versionId/submit',
  requireKpiCompanyAccess,
  hasRequiredPermission('MANAGE_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.submit,
);
router.post(
  '/kpis/:id/versions/:versionId/return',
  requireKpiCompanyAccess,
  hasRequiredPermission('APPROVE_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.returnForCorrection,
);
router.post(
  '/kpis/:id/versions/:versionId/publish',
  requireKpiCompanyAccess,
  hasRequiredPermission('APPROVE_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.publish,
);
router.post(
  '/kpis/:id/versions/:versionId/deactivate',
  requireKpiCompanyAccess,
  hasRequiredPermission('MANAGE_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.deactivate,
);
router.post(
  '/kpis/:id/versions/:versionId/archive',
  requireKpiCompanyAccess,
  hasRequiredPermission('MANAGE_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.archive,
);
router.post(
  '/kpis/:id/versions',
  requireKpiCompanyAccess,
  hasRequiredPermission('MANAGE_KPI_LIBRARY', { allowAdmin: true }),
  KpiController.createVersion,
);

// ============ Performance Dashboard ============
router.get(
  '/dashboard',
  requireCompanyScopedDashboardAccess,
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.viewDashboard, { allowAdmin: true }),
  PerformanceDashboardController.getDashboard,
);

// ============ Goals ============
router.get('/goals', hasRequiredPermission(PERFORMANCE_PERMISSIONS.viewGoals, { allowAdmin: true }), GoalController.getAll);
router.get(
  '/goals/:id',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.viewGoals, { allowAdmin: true }),
  validateGoalIdParam,
  GoalController.getById,
);
router.post(
  '/goals',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageGoals, { allowAdmin: true }),
  validateCreateGoal,
  GoalController.create,
);
router.put(
  '/goals/:id',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageGoals, { allowAdmin: true }),
  validateGoalIdParam,
  validateUpdateGoal,
  GoalController.update,
);
router.patch(
  '/goals/:id/progress',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageGoals, { allowAdmin: true }),
  validateGoalIdParam,
  validateUpdateGoalProgress,
  GoalController.updateProgress,
);
router.delete(
  '/goals/:id',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageGoals, { allowAdmin: true }),
  validateGoalIdParam,
  GoalController.delete,
);

// ============ Appraisal Cycles ============
router.get(
  '/cycles',
  requireCompanyScopedCycleAccess,
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.viewCycles, { allowAdmin: true }),
  AppraisalController.getAllCycles,
);
router.get(
  '/cycles/:id',
  requireCompanyScopedCycleAccess,
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.viewCycles, { allowAdmin: true }),
  validateAppraisalCycleIdParam,
  AppraisalController.getCycleById,
);
router.post(
  '/cycles',
  requireCompanyScopedCycleAccess,
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageCycles, { allowAdmin: true }),
  validateCreateAppraisalCycle,
  AppraisalController.createCycle,
);
router.put(
  '/cycles/:id',
  requireCompanyScopedCycleAccess,
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageCycles, { allowAdmin: true }),
  validateAppraisalCycleIdParam,
  validateUpdateAppraisalCycle,
  AppraisalController.updateCycle,
);
router.post(
  '/cycles/:id/activate',
  requireCompanyScopedCycleAccess,
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.approveCycles, { allowAdmin: true }),
  validateAppraisalCycleIdParam,
  AppraisalController.activateCycle,
);
router.post(
  '/cycles/:id/close',
  requireCompanyScopedCycleAccess,
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.approveCycles, { allowAdmin: true }),
  validateAppraisalCycleIdParam,
  AppraisalController.closeCycle,
);

// ============ Appraisals ============
router.get(
  '/appraisals',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.viewAppraisals, { allowAdmin: true }),
  AppraisalController.getAppraisals,
);
router.get(
  '/appraisals/:id',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.viewAppraisals, { allowAdmin: true }),
  validateAppraisalIdParam,
  AppraisalController.getAppraisalById,
);
router.post(
  '/appraisals',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageAppraisals, { allowAdmin: true }),
  validateSubmitAppraisal,
  AppraisalController.submitAppraisal,
);
router.put(
  '/appraisals/:id',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageAppraisals, { allowAdmin: true }),
  validateAppraisalIdParam,
  validateUpdateAppraisal,
  AppraisalController.updateAppraisal,
);
router.post(
  '/appraisals/:id/submit',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageAppraisals, { allowAdmin: true }),
  validateAppraisalIdParam,
  AppraisalController.submitForReview,
);
router.post(
  '/appraisals/:id/review',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.approveAppraisals, { allowAdmin: true }),
  validateAppraisalIdParam,
  validateReviewAppraisal,
  AppraisalController.reviewAppraisal,
);
router.delete(
  '/appraisals/:id',
  hasRequiredPermission(PERFORMANCE_PERMISSIONS.manageAppraisals, { allowAdmin: true }),
  validateAppraisalIdParam,
  AppraisalController.deleteAppraisal,
);

export const performanceRoutes = router;
