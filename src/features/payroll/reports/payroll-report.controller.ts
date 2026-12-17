import config from 'config';
import { NextFunction, Request, Response } from 'express';
import fs from 'fs/promises';
import path from 'path';
import { z } from 'zod';
import { ApiError } from '../../../utils/api-error';
import { apiResponse } from '../../../utils/api-response';
import { logger } from '../../../utils/logger';
import { PayrollReportRepository } from './payroll-report.repository';

const STORAGE_PATH = config.get<string>('payrollReport.storagePath');

export class PayrollReportController {
  static async download(req: Request, res: Response, next: NextFunction) {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const report = await PayrollReportRepository.findById(id);
    if (!report) {
      throw ApiError.notFound('Payroll report not found');
    }
    const filePath = path.resolve(STORAGE_PATH, path.basename(report.fileName));
    return res.download(filePath, path.basename(report.fileName), (error) => {
      if (error) {
        next(error);
      }
    });
  }

  static async create(req: Request, res: Response) {
    if (!req.file) {
      throw ApiError.badRequest('No file uploaded');
    }
    const payrollReportPayload = req.body.validated.payrollReport;

    const fullData = {
      ...payrollReportPayload,
      fileName: req.file.filename,
      uploadedBy: req.user?.id,
    };

    const report = await PayrollReportRepository.create(fullData);
    res.status(201).json(apiResponse({ data: report.id, message: 'Payroll report uploaded successfully' }));
  }

  static async getAll(req: Request, res: Response) {
    const { page, rows } = req.pagination;
    const { count, rows: payrollReports } = await PayrollReportRepository.findAll({ rows, page });

    res.json(
      apiResponse({
        data: payrollReports,
        message: 'Payroll report(s) fetched successfully',
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
      }),
    );
  }

  static async delete(req: Request, res: Response) {
    const id = parseInt(req.params.id);
    const report = await PayrollReportRepository.findById(id);

    if (!report) {
      throw ApiError.notFound('Payroll report not found');
    }

    const filePath = path.join(STORAGE_PATH, report.fileName);

    await fs.unlink(filePath).catch((err) => {
      logger.error(`File deletion failed for RequestID: ${req.requestId}: File path is ${filePath}:`, err.message);
    });

    await PayrollReportRepository.delete(id);

    res.json(apiResponse({ data: {}, message: 'Payroll report deleted successfully' }));
  }
}
