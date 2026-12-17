import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { logger } from '../../utils/logger';
import { Employee } from '../employee/employee.model';
import { NotificationService } from '../notifications/notification.service';
import { Onboarding } from './onboarding.model';

export class OnboardingController {
  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const { employeeId, documentType, documentName, documentUrl, notes } = req.body;

      const onboarding = await Onboarding.create({
        employeeId,
        documentType,
        documentName,
        documentUrl,
        notes,
        status: 'submitted',
        submittedAt: new Date(),
      });

      await NotificationService.notify('ONBOARDING_REVIEW', {
        recordId: onboarding.id,
        employeeId: onboarding.employeeId,
        userId: req.user?.id,
        occurrence: 'initial',
      });
      const createdOnboarding = await Onboarding.findByPk(onboarding.id, {
        include: [{ model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] }],
      });

      res.status(201).json(apiResponse({ data: createdOnboarding, message: 'Document uploaded successfully' }));
    } catch (error) {
      logger.error(`Error creating onboarding document: ${error}`);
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
        include: [{ model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] }],
        order: [['createdAt', 'DESC']],
      });

      res.json(
        apiResponse({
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
      if (!req.user?.permissions?.includes('MANAGE_ONBOARDING') && String(req.user?.employeeRecord?.id) !== employeeId) {
        throw ApiError.forbidden('You do not have permission to access this onboarding record');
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
        apiResponse({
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

      res.json(apiResponse({ data: onboarding, message: '' }));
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

      const updateData: any = { status, notes };

      if (documentUrl) {
        updateData.documentUrl = documentUrl;
      }
      if (status === 'submitted') {
        updateData.submittedAt = new Date();
      }
      if (status === 'approved' || status === 'rejected') {
        updateData.reviewedBy = req.user?.id;
        updateData.reviewedAt = new Date();
      }

      if (status && status !== onboarding.status) {
        const occurrence = onboarding.decisionVersion + 1;
        const [updated] = await Onboarding.update(
          { ...updateData, decisionVersion: occurrence },
          {
            where: { id: onboarding.id, status: onboarding.status, decisionVersion: onboarding.decisionVersion },
          },
        );
        if (!updated) {
          throw ApiError.conflict('Document review already changed.');
        }
        const payload = { recordId: onboarding.id, employeeId: onboarding.employeeId, occurrence };
        if (status === 'submitted') {
          await NotificationService.notify('ONBOARDING_REVIEW', { ...payload, userId: req.user?.id });
        }
        if (status === 'approved') {
          await NotificationService.notify('ONBOARDING_APPROVED', payload);
        }
        if (status === 'rejected') {
          await NotificationService.notify('ONBOARDING_REJECTED', payload);
        }
      } else {
        // Editing notes or the file must not overwrite a concurrent decision.
        delete updateData.status;
        await onboarding.update(updateData);
      }

      const updatedOnboarding = await Onboarding.findByPk(id, {
        include: [{ model: Employee, as: 'employee', attributes: ['id', 'firstName', 'lastName', 'email'] }],
      });

      res.json(apiResponse({ data: updatedOnboarding, message: 'Document updated successfully' }));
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

      // Change status to pending instead of deleting
      await onboarding.update({
        status: 'pending',
        documentUrl: '', // Set to empty string instead of null
        submittedAt: undefined, // Set to undefined instead of null
      });

      res.json(
        apiResponse({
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
