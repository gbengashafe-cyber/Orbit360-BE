import { Router } from 'express';
import { hasRequiredPermission } from '../../utils/check-permission';
import { validateAuthToken } from '../authentication/auth.middleware';
import { LoanController } from './loan.controller';
import { validateLoan, validateLoanReview } from './loan.validators';

const router = Router();

router.use([validateAuthToken]);

router.get('/', hasRequiredPermission('LIST_LOANS'), LoanController.get);
router.get('/dashboard', hasRequiredPermission('LIST_LOANS'), LoanController.getDashboard);
router.get('/:id', hasRequiredPermission('LIST_LOANS'), LoanController.getById);
router.put('/:id', hasRequiredPermission('MANAGE_LOANS'), validateLoan, LoanController.update);
router.post('/:loanId/events', hasRequiredPermission('MANAGE_LOANS'), LoanController.requestEvent);
router.post('/:loanId/events/:requestId/approval', hasRequiredPermission('APPROVE_LOANS'), LoanController.decideEvent);
router.post('/:loanId/events/:requestId/rejection', hasRequiredPermission('APPROVE_LOANS'), LoanController.decideEvent);
router.patch('/:loanId/reviews', hasRequiredPermission('MANAGE_LOANS'), validateLoanReview, LoanController.reviewLoanRequest);
router.post('/:loanId/approval', hasRequiredPermission('APPROVE_LOANS'), LoanController.approve);
router.post('/:loanId/rejection', hasRequiredPermission('APPROVE_LOANS'), LoanController.reject);

export { router as loanRoutes };
