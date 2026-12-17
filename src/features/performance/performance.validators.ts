import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

const createGoalSchema = z.object({
  employeeId: z.number().int('Employee ID must be an integer').min(1, 'Employee ID is required'),
  title: z.string().min(3, 'Title must be at least 3 characters').max(255, 'Title must be at most 255 characters'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  targetValue: z.number().positive('Target value must be positive').optional(),
  startDate: z.iso.date('Invalid start date format'),
  endDate: z.iso.date('Invalid end date format'),
  assignedBy: z.string().optional(),
});

const updateGoalSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters').max(255, 'Title must be at most 255 characters').optional(),
  description: z.string().min(10, 'Description must be at least 10 characters').optional(),
  targetValue: z.number().positive('Target value must be positive').optional(),
  startDate: z.iso.date('Invalid start date format').optional(),
  endDate: z.iso.date('Invalid end date format').optional(),
});

const updateGoalProgressSchema = z.object({
  currentProgress: z.number().min(0, 'Progress cannot be negative').optional(),
  completionPercentage: z
    .number()
    .min(0, 'Completion percentage cannot be negative')
    .max(100, 'Completion percentage cannot exceed 100')
    .optional(),
  status: z.enum(['not_started', 'in_progress', 'completed', 'failed', 'on_hold'], { message: 'Invalid goal status' }).optional(),
});

const createAppraisalCycleSchema = z.object({
  cycleName: z.string().min(3, 'Cycle name must be at least 3 characters').max(255, 'Cycle name must be at most 255 characters'),
  description: z.string().optional(),
  startDate: z.iso.date('Invalid start date format'),
  endDate: z.iso.date('Invalid end date format'),
  reviewDeadline: z.iso.date('Invalid review deadline format'),
  createdBy: z.string().min(1, 'Created by is required').optional(),
  department: z.string().optional(),
});

const updateAppraisalCycleSchema = z.object({
  cycleName: z
    .string()
    .min(3, 'Cycle name must be at least 3 characters')
    .max(255, 'Cycle name must be at most 255 characters')
    .optional(),
  description: z.string().optional(),
  startDate: z.iso.date('Invalid start date format').optional(),
  endDate: z.iso.date('Invalid end date format').optional(),
  reviewDeadline: z.iso.date('Invalid review deadline format').optional(),
  department: z.string().optional(),
});

const submitAppraisalSchema = z.object({
  appraisalCycleId: z.number().int('Appraisal cycle ID must be an integer').min(1, 'Appraisal cycle ID is required'),
  employeeId: z.number().int('Employee ID must be an integer').min(1, 'Employee ID is required'),
  managerId: z.number().int('Manager ID must be an integer').min(1, 'Manager ID is required'),
  performanceSummary: z.string().min(10, 'Performance summary must be at least 10 characters').optional(),
  strengths: z.string().min(5, 'Strengths must be at least 5 characters').optional(),
  areasForImprovement: z.string().min(5, 'Areas for improvement must be at least 5 characters').optional(),
});

const reviewAppraisalSchema = z.object({
  overallRating: z.number().min(1, 'Rating must be at least 1').max(5, 'Rating must be at most 5'),
  goalsAchievement: z.number().min(0, 'Goals achievement cannot be negative').max(100, 'Goals achievement cannot exceed 100'),
});

const updateAppraisalSchema = z.object({
  performanceSummary: z.string().min(10, 'Performance summary must be at least 10 characters').optional(),
  strengths: z.string().min(5, 'Strengths must be at least 5 characters').optional(),
  areasForImprovement: z.string().min(5, 'Areas for improvement must be at least 5 characters').optional(),
});

const goalIdParamSchema = z.object({
  id: z
    .string()
    .refine((val) => !isNaN(Number(val)), { message: 'Goal ID must be a number' })
    .transform(Number),
});

const appraisalCycleIdParamSchema = z.object({
  id: z
    .string()
    .refine((val) => !isNaN(Number(val)), { message: 'Appraisal cycle ID must be a number' })
    .transform(Number),
});

const appraisalIdParamSchema = z.object({
  id: z
    .string()
    .refine((val) => !isNaN(Number(val)), { message: 'Appraisal ID must be a number' })
    .transform(Number),
});

const validate =
  (schema: z.ZodObject<any>, source: 'body' | 'params' | 'query' = 'body') =>
  (req: Request, res: Response, next: NextFunction) => {
    schema.parse(req[source]);
    next();
  };

const validateCreateGoal = validate(createGoalSchema, 'body');
const validateUpdateGoal = validate(updateGoalSchema, 'body');
const validateUpdateGoalProgress = validate(updateGoalProgressSchema, 'body');
const validateGoalIdParam = validate(goalIdParamSchema, 'params');
const validateCreateAppraisalCycle = validate(createAppraisalCycleSchema, 'body');
const validateUpdateAppraisalCycle = validate(updateAppraisalCycleSchema, 'body');
const validateAppraisalCycleIdParam = validate(appraisalCycleIdParamSchema, 'params');
const validateSubmitAppraisal = validate(submitAppraisalSchema, 'body');
const validateReviewAppraisal = validate(reviewAppraisalSchema, 'body');
const validateUpdateAppraisal = validate(updateAppraisalSchema, 'body');
const validateAppraisalIdParam = validate(appraisalIdParamSchema, 'params');

export {
  validateAppraisalCycleIdParam,
  validateAppraisalIdParam,
  validateCreateAppraisalCycle,
  validateCreateGoal,
  validateGoalIdParam,
  validateReviewAppraisal,
  validateSubmitAppraisal,
  validateUpdateAppraisal,
  validateUpdateAppraisalCycle,
  validateUpdateGoal,
  validateUpdateGoalProgress,
};
