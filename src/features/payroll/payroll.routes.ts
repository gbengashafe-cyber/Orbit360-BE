import { Router } from 'express';
import { hasAnyRequiredPermission, hasRequiredPermission } from '../../utils/check-permission';
import { validateAuthToken } from '../authentication/auth.middleware';
import { PayrollController } from './payroll.controller';
import { validateGeneratePayroll, validateUpdatePayroll } from './payroll.validators';

const router = Router();

router.use(validateAuthToken);

router.param('employeeId', (req, res, next, val) => {
  req.params.employeeId = val.toUpperCase();
  next();
});

router.get('/', hasRequiredPermission('LIST_PAYROLLS'), PayrollController.getAll);
router.get('/employees/:employeeId', hasRequiredPermission('LIST_PAYROLLS'), PayrollController.getByEmployee);
router.get(
  '/companies/:companyId/batches/periods/:payPeriod',
  hasAnyRequiredPermission(['LIST_PAYROLLS', 'MANAGE_PAYROLLS']),
  PayrollController.getBatchByPeriod,
);
router.get('/companies/:companyId/periods/:payPeriod', hasRequiredPermission('LIST_PAYROLLS'), PayrollController.getByPayPeriod);
router.get('/:id', hasRequiredPermission('LIST_PAYROLLS'), PayrollController.getById);
router.post('/', hasRequiredPermission('MANAGE_PAYROLLS'), validateGeneratePayroll, PayrollController.generate);
router.put('/:id', hasRequiredPermission('MANAGE_PAYROLLS'), validateUpdatePayroll, PayrollController.update);
router.post('/:id/approval', hasRequiredPermission('APPROVE_PAYROLLS'), PayrollController.approve);
router.post('/:id/rejection', hasRequiredPermission('APPROVE_PAYROLLS'), PayrollController.reject);
router.patch('/:id/override-request', hasRequiredPermission('MANAGE_PAYROLLS'), PayrollController.queueForOverride);
router.get(
  '/:id/override-history',
  hasAnyRequiredPermission(['MANAGE_PAYROLLS', 'APPROVE_PAYROLL_OVERRIDE']),
  PayrollController.overrideHistory,
);
router.patch('/:id/override-approval', hasRequiredPermission('APPROVE_PAYROLL_OVERRIDE'), PayrollController.approveOverride);
router.patch('/:id/override-rejection', hasRequiredPermission('APPROVE_PAYROLL_OVERRIDE'), PayrollController.rejectOverride);

export { router as payrollRoutes };
