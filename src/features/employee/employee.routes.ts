import { Router } from 'express';
import { hasRequiredPermission } from '../../utils/check-permission';
import { validateAuthToken } from '../authentication/auth.middleware';
import { EmployeeController } from './employee.controller';
import { validateCreateEmployee, validateEmployeeLoanRequest, validateUpdateEmployee } from './employee.validators';

const router = Router();

router.use([validateAuthToken]);

// Employee interactions
router.get('/me', EmployeeController.getUserEmployeeRecord);
router.get(
  '/:id/payrolls',
  (req, res, next) => {
    if (req.user?.employeeRecord?.id && String(req.user.employeeRecord.id) === req.params.id) {
      return next();
    }
    return hasRequiredPermission('LIST_PAYROLLS')(req, res, next);
  },
  EmployeeController.getEmployeePayrollRecords,
);
router.get('/loans', EmployeeController.getLoanRecords);
router.get('/training-requests', EmployeeController.getTrainingRequests);
router.post('/loans', validateEmployeeLoanRequest, EmployeeController.createLoanRequest);
router.put('/loans/:loanId', validateEmployeeLoanRequest, EmployeeController.updateLoanRequest);
router.patch('/loans/:loanId/cancellation', EmployeeController.cancelLoanRequest);

// HR Interactions
router.get('/', hasRequiredPermission('LIST_EMPLOYEES'), EmployeeController.getAll);
router.get('/directory', hasRequiredPermission('LIST_EMPLOYEES'), EmployeeController.getDirectory);
router.get('/audit-directory', hasRequiredPermission('LIST_EMPLOYEE_DIRECTORY'), EmployeeController.getAuditDirectory);
router.get('/:id/suspensions', hasRequiredPermission('MANAGE_EMPLOYEES'), EmployeeController.getSuspensions);
router.get('/:id', hasRequiredPermission('LIST_EMPLOYEES'), EmployeeController.getById);
router.post('/', hasRequiredPermission('MANAGE_EMPLOYEES'), validateCreateEmployee, EmployeeController.createCreationRequest);
router.patch(
  '/:id',
  hasRequiredPermission('MANAGE_EMPLOYEES'),
  validateUpdateEmployee,
  EmployeeController.createModificationRequest,
);
router.post('/maintenance/:id/approval', hasRequiredPermission('APPROVE_EMPLOYEES'), EmployeeController.approve);
router.post('/maintenance/:id/rejection', hasRequiredPermission('APPROVE_EMPLOYEES'), EmployeeController.reject);

export { router as employeeRoutes };
