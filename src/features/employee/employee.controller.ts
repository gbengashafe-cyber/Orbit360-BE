import { Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { ApprovalUtil } from '../../utils/approval.util';
import { requireUser } from '../authentication/authenticated-user';
import { PayrollRepository } from '../payroll/payroll.repository';
import { TrainingRequestService } from '../training/training-request.service';
import { EmployeeSuspensionService } from './employee-suspension.service';
import { EmployeeRepository } from './employee.repository';
import { EmployeeService } from './employee.service';

export class EmployeeController {
  static readonly getSuspensions = async (req: Request, res: Response) => {
    const employeeId = Number(req.params.id);
    if (!Number.isInteger(employeeId) || employeeId < 1) {
      throw ApiError.badRequest('Invalid employee ID');
    }
    const suspensions = await EmployeeSuspensionService.list(employeeId, requireUser(req).id);
    return res.json(apiResponse({ data: suspensions, message: 'Employee suspensions fetched successfully' }));
  };
  static readonly getAuditDirectory = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;
    const result = await EmployeeRepository.findAuditDirectory({ page, rows, filters: req.parsedQuery });

    return res.json(
      apiResponse({
        data: result.rows,
        message: 'Employee directory fetched successfully',
        pagination: { total: result.count, page, rows, pages: Math.ceil(result.count / rows) },
      }),
    );
  };

  static async getAll(req: Request, res: Response) {
    const { page, rows } = req.pagination;

    const { count, rows: employees } = await EmployeeRepository.readWithNoCompany({
      rows,
      page,
      filters: req.parsedQuery,
    });

    res.json(
      apiResponse({
        message: 'Employees fetched successfully',
        data: employees,
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
      }),
    );
  }

  static async getUserEmployeeRecord(req: Request, res: Response) {
    if (!req.user?.employeeRecord) {
      throw ApiError.notFound('No employee record found for user');
    }

    res.json(apiResponse({ data: req.user?.employeeRecord, message: 'Employee fetched successfully' }));
  }

  static async getEmployeePayrollRecords(req: Request, res: Response) {
    const { id } = req.params;
    const { page, rows } = req.pagination;

    const { count, rows: payrolls } = await PayrollRepository.getByEmployee({
      employeeId: id,
      rows,
      page,
      filters: req.parsedQuery,
    });

    return res.json(
      apiResponse({
        data: payrolls,
        message: 'Payroll record(s) fetched successfully',
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
      }),
    );
  }

  static readonly createLoanRequest = async (req: Request, res: Response) => {
    const employeeId = req.user?.employeeRecord?.id;
    const userId = req.user?.id;
    const loan = req.body?.validated?.loan;

    if (!loan) {
      throw ApiError.badRequest('Invalid loan details provided');
    }

    const response = await EmployeeService.createLoanRequest({ employeeId: Number(employeeId), loan, userId: Number(userId) });

    res.status(201).json(apiResponse({ message: 'Loan request initiated successfully', data: { id: response.id } }));
  };

  static readonly updateLoanRequest = async (req: Request, res: Response) => {
    const employeeId = req.user?.employeeRecord?.id;
    const userId = req.user?.id;
    const loan = req.body?.validated?.loan;
    const loanId = req.params?.loanId;

    if (!loan || !loanId) {
      throw ApiError.badRequest('Invalid loan details provided');
    }
    await EmployeeService.updateLoanRequest({
      employeeId: Number(employeeId),
      loan,
      userId: Number(userId),
      loanId: Number(loanId),
    });

    res.status(201).json(apiResponse({ message: 'Loan request updated successfully', data: {} }));
  };

  static readonly cancelLoanRequest = async (req: Request, res: Response) => {
    const employeeId = req.user?.employeeRecord?.id;
    const loanId = req.params?.loanId;

    await EmployeeService.cancelLoanRequest({ employeeId: Number(employeeId), loanId: Number(loanId) });

    res.status(201).json(apiResponse({ message: 'Loan request initiated successfully', data: {} }));
  };

  static async getTrainingRequests(req: Request, res: Response) {
    const employeeId = req.user?.employeeRecord?.id;
    const { page, rows } = req.pagination;

    const requests = await TrainingRequestService.getRequestsByEmployee({ employeeId, page, rows });

    res.json(
      apiResponse({
        data: requests,
        message: 'Training requests fetched successfully',
      }),
    );
  }

  static async getLoanRecords(req: Request, res: Response) {
    const employeeId = req.user?.employeeRecord?.id;
    const { page, rows } = req.pagination;

    if (!employeeId) {
      throw ApiError.unauthenticated('There is no record found for the logged in email address');
    }

    const { count, rows: loans } = await EmployeeService.getLoans({
      employeeId: employeeId,
      rows,
      page,
    });

    res.json(
      apiResponse({
        data: loans,
        message: 'Loan record(s) fetched successfully',
        pagination: {
          total: count,
          page,
          rows,
          pages: Math.ceil(count / rows),
        },
      }),
    );
  }

  static async getById(req: Request, res: Response) {
    const { id } = req.params;

    const employee = await EmployeeRepository.readById(id);

    if (!employee) {
      throw ApiError.notFound('Employee not found');
    }

    return res.json(apiResponse({ data: employee, message: 'Employee fetched successfully' }));
  }

  static readonly createCreationRequest = async (req: Request, res: Response) => {
    const makerId = req.user?.id as number;
    const payload = req.body.validated.employee;

    const requestId = await EmployeeService.initiateEmployeeCreation(payload, makerId);

    res.status(201).json(
      apiResponse({
        message: 'New employee request submitted for authorization.',
        data: { requestId },
      }),
    );
  };

  static readonly createModificationRequest = async (req: Request, res: Response) => {
    const id = req.params?.id;
    const makerId = req.user?.id as number;
    const payload = req.body.validated.employee;

    const result = await EmployeeService.initiateEmployeeMaintenance({ employeeId: Number(id), makerId, payload });

    res.status(201).json({
      success: true,
      message: 'Change request submitted for authorization.',
      data: { requestId: result.id },
    });
  };

  static readonly approve = async (req: Request, res: Response) => {
    const { id } = req.params;
    const checkerId = requireUser(req).id;
    const comment = ApprovalUtil.parseComment(req.body, 'APPROVED');

    await EmployeeService.approveMaintenance(Number(id), checkerId, comment ?? '');

    res.status(200).json(
      apiResponse({
        data: {},
        message: 'Employee modification approved and data updated successfully.',
      }),
    );
  };

  static readonly reject = async (req: Request, res: Response) => {
    const id = req.params?.id;
    const checkerId = requireUser(req).id;
    const comment = ApprovalUtil.parseComment(req.body, 'REJECTED');

    await EmployeeService.rejectMaintenance(Number(id), checkerId, comment!);

    res.status(200).json(
      apiResponse({
        data: {},
        message: 'Employee modification rejected.',
      }),
    );
  };

  static readonly getDirectory = async (req: Request, res: Response) => {
    const { page, rows } = req.pagination;

    const result = await EmployeeService.getDirectory({ page, rows, filters: req.parsedQuery });

    return res.json(
      apiResponse({
        message: 'Active employee directory retrieved',
        ...result,
      }),
    );
  };
}
