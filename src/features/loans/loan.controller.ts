import { Request, Response } from 'express';
import { z } from 'zod';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { ApprovalUtil } from '../../utils/approval.util';
import { LoanService } from './loan-service';
import { LoanRepository } from './loan.repository';
import { assertEmployeeInHrScope, hrEmployeeWhere } from '../../dashboard/hr-dashboard/hr-workflow-scope';

export class LoanController {
  static readonly requestEvent = async (req: Request, res: Response) => {
    const { eventType, effectiveDate } = z
      .object({ eventType: z.enum(['DISBURSEMENT', 'PAYOFF']), effectiveDate: z.iso.date() })
      .parse(req.body);
    const request = await LoanService.requestEvent({
      loanId: Number(req.params.loanId),
      requesterId: req.user!.id,
      eventType,
      effectiveDate,
    });
    return res.status(201).json(apiResponse({ data: request, message: 'Loan event submitted for approval' }));
  };

  static readonly decideEvent = async (req: Request, res: Response) => {
    const approved = req.path.endsWith('/approval');
    const comment = z
      .string()
      .max(300)
      .nullable()
      .parse(ApprovalUtil.parseComment(req.body, approved ? 'APPROVED' : 'REJECTED'));
    const request = await LoanService.decideEvent({
      loanId: Number(req.params.loanId),
      requestId: Number(req.params.requestId),
      checkerId: req.user!.id,
      checkerEmployeeId: req.user?.employeeRecord?.id as number,
      approved,
      comment,
    });
    return res.json(apiResponse({ data: request, message: 'Loan event reviewed' }));
  };

  static readonly getDashboard = async (req: Request, res: Response) => {
    const result = await LoanRepository.getDashboard(await hrEmployeeWhere(req.user!.id));

    res.json(
      apiResponse({
        data: result,
        message: 'Fetched loan record(s) successfully',
      }),
    );
  };

  static readonly get = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;
    const filters = req.parsedQuery;

    const { count, rows: loans } = await LoanService.getLoans({
      rows,
      page,
      status: filters?.search,
      employeeId: filters?.employeeId,
      employeeWhere: await hrEmployeeWhere(req.user!.id),
    });

    res.json(
      apiResponse({
        data: loans,
        message: 'Fetched loan record(s) successfully',
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
      }),
    );
  };

  static readonly getById = async (req: Request, res: Response) => {
    const { id } = req.params;
    const loan = await LoanRepository.readById(id);

    if (!loan) {
      throw ApiError.notFound('Loan record not found');
    }
    await assertEmployeeInHrScope(req.user!.id, loan.employeeId);

    res.json(apiResponse({ data: loan, message: 'Loan record fetched successfully' }));
  };

  static readonly update = async (req: Request, res: Response) => {
    const { id } = req.params;
    const loanRequest = req.body.validated.loan;

    const existing = await LoanRepository.readById(id);
    if (!existing) {
      throw ApiError.notFound('Loan record not found');
    }
    await assertEmployeeInHrScope(req.user!.id, existing.employeeId);

    const updatedLoan = await LoanService.editLoan(Number(id), loanRequest);

    res.json(apiResponse({ data: updatedLoan, message: 'Payroll updated successfully' }));
  };

  static readonly delete = async (req: Request, res: Response) => {
    const { id } = req.params;

    const loan = await LoanRepository.readById(id);

    if (!loan) {
      throw ApiError.notFound('Loan record not found');
    }

    await LoanRepository.delete(Number(id));

    res.json(apiResponse({ data: { id }, message: 'Loan record deleted successfully' }));
  };

  static readonly reviewLoanRequest = async (req: Request, res: Response) => {
    const employeeId = req.user?.employeeRecord?.id;
    const loanId = req.params?.loanId;
    const reviewerId = req.user?.id;

    const validatedPayload = req.body.validated?.validatedPayload;

    const loan = await LoanRepository.readById(loanId);
    if (!loan) {
      throw ApiError.notFound('Loan record not found');
    }
    await assertEmployeeInHrScope(req.user!.id, loan.employeeId);

    await LoanService.reviewLoanRequest({
      employeeId: Number(employeeId),
      loanId: Number(loanId),
      payload: validatedPayload,
      reviewerId: Number(reviewerId),
    });

    res.status(201).json(apiResponse({ message: 'Request treated successfully', data: {} }));
  };

  static readonly approve = async (req: Request, res: Response) => {
    const comment = ApprovalUtil.parseComment(req.body, 'APPROVED');
    return LoanController.approveWithComment(req, res, comment);
  };

  private static readonly approveWithComment = async (req: Request, res: Response, comment: string | null) => {
    const { loanId } = req.params;
    const approverId = req.user?.id as number;
    const userEmployeeId = req.user?.employeeRecord?.id as number;
    const approverNote = z
      .string()
      .max(300)
      .parse(comment ?? '');

    const loan = await LoanRepository.readById(loanId);
    if (!loan) {
      throw ApiError.notFound('Loan record not found');
    }
    await assertEmployeeInHrScope(req.user!.id, loan.employeeId);

    await LoanService.approveLoanReview({ loanId: Number(loanId), approverId, userEmployeeId, approverNote });

    return res.json(
      apiResponse({
        data: { id: loanId },
        message: 'Loan review has been approved',
      }),
    );
  };

  static readonly reject = async (req: Request, res: Response) => {
    return LoanController.rejectWithComment(req, res, ApprovalUtil.parseComment(req.body, 'REJECTED')!);
  };

  private static readonly rejectWithComment = async (req: Request, res: Response, comment: string) => {
    const { loanId } = req.params;
    const approverNote = z.string().max(300).parse(comment);
    const approverId = req.user?.id as number;
    const userEmployeeId = req.user?.employeeRecord?.id as number;

    if (!loanId) {
      throw ApiError.badRequest('The loan ID is required');
    }

    const loan = await LoanRepository.readById(loanId);
    if (!loan) {
      throw ApiError.notFound('Loan record not found');
    }
    await assertEmployeeInHrScope(req.user!.id, loan.employeeId);

    await LoanService.rejectLoanReview({ loanId: Number(loanId), approverId, approverNote, userEmployeeId });

    return res.json(
      apiResponse({
        data: { id: loanId },
        message: 'Loan review returned for further review.',
      }),
    );
  };
}
