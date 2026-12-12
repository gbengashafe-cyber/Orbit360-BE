import { NextFunction, Request, Response } from 'express';
import z from 'zod';
import { LOAN_STATUS, reviewerDecisionOptions } from './loan.model';

const loanSchema = z.object({
  employeeId: z.coerce.number('EmployeeID is required').int(),
  loanTypeId: z.coerce.number().int().positive(),
  principalAmount: z.coerce.number<number>().positive(),
  interestRate: z.number().min(0).max(100),
  tenureMonths: z.number().int().positive(),
  startDate: z.iso.date(),
  notes: z.string().max(1000).optional(),
});

const updateLoanSchema = loanSchema.extend({
  status: z.enum(LOAN_STATUS),
});

const validateLoan = (req: Request, res: Response, next: NextFunction) => {
  let schema: z.ZodObject;
  if (req.method === 'POST') {
    schema = loanSchema;
  } else {
    schema = updateLoanSchema;
  }

  const result = schema.parse(req.body);

  req.body.validated = { loan: result };
  next();
};

const loanReviewSchema = z
  .object({
    reviewerDecision: z.preprocess(
      (val) => (typeof val === 'string' ? val.toUpperCase() : val),
      z.enum(reviewerDecisionOptions, 'Invalid decision was provided'),
    ),
    reviewerNote: z.string().max(300),
  })
  .refine(
    ({ reviewerDecision, reviewerNote }) => {
      return !(reviewerDecision.toUpperCase() === 'REJECT' && reviewerNote.length < 2);
    },
    { message: 'Note is required if recommendation is `Reject`', path: ['reviewerNote'] },
  );

const validateLoanReview = (req: Request, _res: Response, next: NextFunction) => {
  const result = loanReviewSchema.parse(req.body);

  req.body.validated = { validatedPayload: result };
  next();
};

export { validateLoan, validateLoanReview };
