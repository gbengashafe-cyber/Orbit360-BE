import { Router } from 'express';
import { validateAuthToken } from '../../authentication/auth.middleware';
import { PayrollReportController } from './payroll-report.controller';
import { uploadReport } from './payroll-report.middleware';
import { validatePayrollReport } from './payroll-report.validators';
import { hasRequiredPermission } from '../../../utils/check-permission';

const router = Router();

/**
 * @route   POST /api/payroll-reports
 * @desc    Upload a new payroll Excel report
 * @access  Private (HR/Finance)
 */
router.post(
  '/',
  validateAuthToken,
  hasRequiredPermission('MANAGE_PAYROLLS'),
  uploadReport.single('reportFile'),
  validatePayrollReport,
  PayrollReportController.create,
);

/**
 * @route   GET /api/payroll-reports
 * @desc    Get all payroll reports with pagination
 * @access  Private
 */
router.get('/', validateAuthToken, hasRequiredPermission('LIST_PAYROLLS'), PayrollReportController.getAll);
router.get('/:id/download', validateAuthToken, hasRequiredPermission('LIST_PAYROLLS'), PayrollReportController.download);

/**
 * @route   DELETE /api/payroll-reports/:id
 * @desc    Delete a payroll report and its physical file
 * @access  Private (Admin/HR)
 */
router.delete('/:id', validateAuthToken, hasRequiredPermission('MANAGE_PAYROLLS'), PayrollReportController.delete);

export { router as payrollReportRoutes };
