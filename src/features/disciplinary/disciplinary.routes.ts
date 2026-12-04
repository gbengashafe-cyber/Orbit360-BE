import { Router } from 'express';
import { reportRows } from './disciplinary.reporting';
import { workspace } from './disciplinary.workspace';
import { DisciplinaryService } from './disciplinary.service';
import { ApiResponse } from '../../utils/api-response';
import { validateAuthToken } from '../authentication/auth.middleware';
import { DisciplinaryController } from './disciplinary.controller';
import { DISCIPLINARY_PERMISSIONS, requireDisciplinaryPermission } from './disciplinary.auth';
import multer from 'multer';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 } });

const router = Router();
router.use(validateAuthToken);
router.use(workspace);
router.patch(
  '/:id/outcomes/:outcomeId/implementation',
  requireDisciplinaryPermission(DISCIPLINARY_PERMISSIONS.manage),
  async (req, res) => {
    res.json(
      ApiResponse({
        data: await DisciplinaryService.implement(req.user!, Number(req.params.id), Number(req.params.outcomeId), req.body),
      }),
    );
  },
);
router.get('/analytics', async (req, res) => {
  res.json(ApiResponse({ data: await reportRows(req.user!) }));
});
router.get('/employees/:employeeId/history', async (req, res) => {
  res.json(ApiResponse({ data: await DisciplinaryService.history(req.user!, Number(req.params.employeeId)) }));
});
router.post('/', requireDisciplinaryPermission(DISCIPLINARY_PERMISSIONS.initiate), DisciplinaryController.create);
router.get(
  '/',
  requireDisciplinaryPermission(
    DISCIPLINARY_PERMISSIONS.view,
    DISCIPLINARY_PERMISSIONS.initiate,
    DISCIPLINARY_PERMISSIONS.manage,
    DISCIPLINARY_PERMISSIONS.approve,
  ),
  DisciplinaryController.list,
);
router.get(
  '/evidence/:evidenceId/download',
  requireDisciplinaryPermission(
    DISCIPLINARY_PERMISSIONS.approve,
    DISCIPLINARY_PERMISSIONS.view,
    DISCIPLINARY_PERMISSIONS.initiate,
    DISCIPLINARY_PERMISSIONS.manage,
  ),
  DisciplinaryController.downloadEvidence,
);
router.get(
  '/:id/sla',
  requireDisciplinaryPermission(DISCIPLINARY_PERMISSIONS.view, DISCIPLINARY_PERMISSIONS.manage, DISCIPLINARY_PERMISSIONS.approve),
  DisciplinaryController.sla,
);
router.get(
  '/:id',
  requireDisciplinaryPermission(
    DISCIPLINARY_PERMISSIONS.view,
    DISCIPLINARY_PERMISSIONS.initiate,
    DISCIPLINARY_PERMISSIONS.manage,
    DISCIPLINARY_PERMISSIONS.approve,
  ),
  DisciplinaryController.detail,
);
router.patch('/:id', requireDisciplinaryPermission(DISCIPLINARY_PERMISSIONS.initiate), DisciplinaryController.update);
router.post('/:id/submit', requireDisciplinaryPermission(DISCIPLINARY_PERMISSIONS.initiate), DisciplinaryController.submit);
router.post('/:id/transition', requireDisciplinaryPermission(DISCIPLINARY_PERMISSIONS.manage), DisciplinaryController.transition);
router.post('/:id/report/submit', requireDisciplinaryPermission(DISCIPLINARY_PERMISSIONS.manage), DisciplinaryController.report);
router.post('/:id/approval', requireDisciplinaryPermission(DISCIPLINARY_PERMISSIONS.approve), DisciplinaryController.approve);
router.post(
  '/:id/evidence',
  requireDisciplinaryPermission(DISCIPLINARY_PERMISSIONS.initiate, DISCIPLINARY_PERMISSIONS.manage),
  upload.single('file'),
  DisciplinaryController.uploadEvidence,
);
export const disciplinaryRoutes = router;
