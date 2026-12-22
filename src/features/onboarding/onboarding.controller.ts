import { NotificationService } from '../notifications/notification.service';
import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { ApiResponse } from '../../utils/api-response';
import { logger } from '../../utils/logger';
import { Employee } from '../employee/employee.model';
import { Onboarding } from './onboarding.model';
import { assertEmployeeInHrScope, hrEmployeeWhere } from '../../dashboard/hr-dashboard/hr-workflow-scope';
import { onboardingDocumentService } from './onboarding-document.service';

const canManage = (req: Request) =>
  (req.user?.permissions ?? []).some((permission) => permission.toUpperCase() === 'MANAGE_ONBOARDING');

const buildUpdateData = (status: string, documentUrl: string | undefined, notes: string | undefined, reviewerId: number) => {
  const updateData: any = { status, notes };
  if (documentUrl) updateData.documentUrl = documentUrl;
  if (status === 'submitted') {
    updateData.submittedAt = new Date();
    updateData.reviewedBy = null;
    updateData.reviewedAt = null;
  }
  if (status === 'approved' || status === 'rejected') {
    updateData.reviewedBy = reviewerId;
    updateData.reviewedAt = new Date();
  }
  return updateData;
};

const notifyStatusChange = async (
  status: string,
  payload: { recordId: number; employeeId: number; occurrence: number },
  userId: number,
) => {
  if (status === 'submitted') await NotificationService.notify('ONBOARDING_REVIEW', { ...payload, userId });
  if (status === 'approved') await NotificationService.notify('ONBOARDING_APPROVED', payload);
  if (status === 'rejected') await NotificationService.notify('ONBOARDING_REJECTED', payload);
};

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  pending: ['submitted'],
  submitted: ['approved', 'rejected'],
  rejected: ['submitted'],
  approved: [],
};

export const assertOnboardingTransition = (currentStatus: string, nextStatus: string) => {
  if (currentStatus === nextStatus) return;
  if (!ALLOWED_TRANSITIONS[currentStatus]?.includes(nextStatus)) {
    throw ApiError.conflict(`Onboarding document cannot change from ${currentStatus} to ${nextStatus}.`);
  }
};

export class OnboardingController {
  static async create(req: Request, res: Response, next: NextFunction) {
    let storedDocument: string | undefined;
    let recordCreated = false;
    try {
      const { employeeId, documentType, documentName, documentUrl, notes } = req.body;
      const file = (req as Request & { file?: Express.Multer.File }).file;

      if (!file && !documentUrl) throw ApiError.badRequest('Choose a file to upload');

      await assertEmployeeInHrScope(req.user!.id, Number(employeeId));

      storedDocument = file ? await onboardingDocumentService.store(file) : documentUrl;

      const onboarding = await Onboarding.create({
        employeeId,
        documentType,
        documentName,
        documentUrl: storedDocument,
        notes,
        status: 'submitted',
        submittedAt: new Date(),
      });
      recordCreated = true;

      await NotificationService.notify('ONBOARDING_REVIEW', {
        recordId: onboarding.id,
        employeeId: onboarding.employeeId,
        userId: req.user?.id,
        occurrence: 'initial',
      });
      const createdOnboarding = await Onboarding.findByPk(onboarding.id, {
        include: [{ model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] }],
      });

      res.status(201).json(ApiResponse({ data: createdOnboarding, message: 'Document uploaded successfully' }));
    } catch (error) {
      if (!recordCreated && storedDocument && onboardingDocumentService.isManaged(storedDocument)) {
        await onboardingDocumentService.remove(storedDocument).catch(() => undefined);
      }
      logger.error(`Error creating onboarding document: ${error}`);
      next(error);
    }
  }

  static async download(req: Request, res: Response, next: NextFunction) {
    try {
      const onboarding = await Onboarding.findByPk(req.params.id);
      if (!onboarding) throw ApiError.notFound('Onboarding not found');

      const isOwner = req.user?.employeeRecord?.id === onboarding.employeeId;
      if (!isOwner) {
        if (!canManage(req)) throw ApiError.notFound('Onboarding not found');
        await assertEmployeeInHrScope(req.user!.id, onboarding.employeeId);
      }

      const filePath = onboardingDocumentService.resolve(onboarding.documentUrl);
      return res.download(filePath, onboarding.documentName, (error) => {
        if (error) next(error);
      });
    } catch (error) {
      next(error);
    }
  }

  static async getAll(req: Request, res: Response, next: NextFunction) {
    try {
      const { page, rows } = req.pagination;
      const offset = (page - 1) * rows;

      const { count, rows: onboardings } = await Onboarding.findAndCountAll({
        limit: rows,
        offset,
        include: [
          {
            model: Employee,
            as: 'employee',
            attributes: ['id', 'firstName', 'lastName', 'email'],
            required: true,
            where: await hrEmployeeWhere(req.user!.id),
          },
        ],
        order: [['createdAt', 'DESC']],
      });

      res.json(
        ApiResponse({
          data: onboardings,
          message: '',
          pagination: {
            total: count,
            page,
            rows,
            pages: Math.ceil(count / rows),
          },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching onboardings: ${error}`);
      next(error);
    }
  }

  static async getByEmployee(req: Request, res: Response, next: NextFunction) {
    try {
      const { employeeId } = req.params;
      const isOwner = req.user?.employeeRecord?.id === Number(employeeId);
      if (!isOwner) {
        if (!canManage(req)) throw ApiError.notFound('Onboarding not found');
        await assertEmployeeInHrScope(req.user!.id, Number(employeeId));
      }
      const { page, rows } = req.pagination;
      const offset = (page - 1) * rows;

      const { count, rows: onboardings } = await Onboarding.findAndCountAll({
        where: { employeeId },
        limit: rows,
        offset,
        order: [['createdAt', 'DESC']],
      });

      res.json(
        ApiResponse({
          data: onboardings,
          message: '',
          pagination: {
            total: count,
            page,
            rows,
            pages: Math.ceil(count / rows),
          },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching employee onboardings: ${error}`);
      next(error);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const onboarding = await Onboarding.findByPk(id, {
        include: [{ model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] }],
      });

      if (!onboarding) {
        throw ApiError.notFound('Onboarding not found');
      }
      if (!req.user?.permissions?.includes('MANAGE_ONBOARDING') && req.user?.employeeRecord?.id !== onboarding.employeeId) {
        throw ApiError.forbidden('You do not have permission to access this onboarding record');
      }

      const isOwner = req.user?.employeeRecord?.id === onboarding.employeeId;
      if (!isOwner) {
        if (!canManage(req)) throw ApiError.notFound('Onboarding not found');
        await assertEmployeeInHrScope(req.user!.id, onboarding.employeeId);
      }

      res.json(ApiResponse({ data: onboarding, message: '' }));
    } catch (error) {
      logger.error(`Error fetching onboarding: ${error}`);
      next(error);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { status, documentUrl, notes } = req.body;

      const onboarding = await Onboarding.findByPk(id);
      if (!onboarding) {
        throw ApiError.notFound('Document not found');
      }
      await assertEmployeeInHrScope(req.user!.id, onboarding.employeeId);

      assertOnboardingTransition(onboarding.status, status);

      const updateData = buildUpdateData(status, documentUrl, notes, req.user!.id);

      if (status && status !== onboarding.status) {
        const occurrence = onboarding.decisionVersion + 1;
        const [updated] = await Onboarding.update(
          { ...updateData, decisionVersion: occurrence },
          {
            where: { id: onboarding.id, status: onboarding.status, decisionVersion: onboarding.decisionVersion },
          },
        );
        if (!updated) throw ApiError.conflict('Document review already changed.');
        const payload = { recordId: onboarding.id, employeeId: onboarding.employeeId, occurrence };
        await notifyStatusChange(status, payload, req.user!.id);
      } else {
        // Editing notes or the file must not overwrite a concurrent decision.
        delete updateData.status;
        await onboarding.update(updateData);
      }

      const updatedOnboarding = await Onboarding.findByPk(id, {
        include: [{ model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] }],
      });

      res.json(ApiResponse({ data: updatedOnboarding, message: 'Document updated successfully' }));
    } catch (error) {
      logger.error(`Error updating onboarding document: ${error}`);
      next(error);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const onboarding = await Onboarding.findByPk(id);

      if (!onboarding) {
        throw ApiError.notFound('Document not found');
      }
      await assertEmployeeInHrScope(req.user!.id, onboarding.employeeId);

      const documentUrl = onboarding.documentUrl;
      // Preserve the checklist record while removing its uploaded content.
      await onboarding.update({
        status: 'pending',
        documentUrl: '',
        submittedAt: null,
        reviewedBy: null,
        reviewedAt: null,
      } as any);
      await onboardingDocumentService
        .remove(documentUrl)
        .catch((error) => logger.error(`Could not remove onboarding document content for ${onboarding.id}: ${error}`));

      res.json(
        ApiResponse({
          data: onboarding,
          message: 'Document deleted successfully. Status reset to pending.',
        }),
      );
    } catch (error) {
      logger.error(`Error deleting onboarding document: ${error}`);
      next(error);
    }
  }
}
