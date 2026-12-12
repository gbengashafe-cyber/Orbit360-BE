import { Router } from 'express';
import { isAdmin } from '../../utils/check-permission';
import { validateAuthToken } from '../authentication/auth.middleware';
import { CompanyController } from './company.controller';
import { companyChangeController } from './company-change.provider';

const router = Router();

router.use(validateAuthToken);

router.get('/manage', isAdmin, CompanyController.getAllForManagement);
router.get('/change-requests', isAdmin, companyChangeController.list);
router.post('/change-requests', isAdmin, companyChangeController.create);
router.post('/change-requests/:id/approval', isAdmin, companyChangeController.approve);
router.post('/change-requests/:id/rejection', isAdmin, companyChangeController.reject);
router.post('/:id/change-requests', isAdmin, companyChangeController.update);
router.get('/:companyId/departments', CompanyController.getDepartments);
router.get('/:id', CompanyController.getById);
router.get('/', CompanyController.get);

export { router as companyRoutes };
