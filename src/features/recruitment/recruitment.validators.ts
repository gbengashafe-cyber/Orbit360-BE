import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

export const createJobPostingSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters').max(255, 'Title must be at most 255 characters'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  department: z.string().min(1, 'Department is required'),
  location: z.string().min(1, 'Location is required'),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'temporary'], { message: 'Invalid employment type' }).optional(),
  salaryRangeMin: z.number().positive('Salary range minimum must be positive').optional(),
  salaryRangeMax: z.number().positive('Salary range maximum must be positive').optional(),
  requirements: z.string().optional(),
  createdBy: z.string().min(1, 'Created by is required'),
});

const updateJobPostingSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters').max(255, 'Title must be at most 255 characters').optional(),
  description: z.string().min(10, 'Description must be at least 10 characters').optional(),
  department: z.string().min(1, 'Department is required').optional(),
  location: z.string().min(1, 'Location is required').optional(),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'temporary'], { message: 'Invalid employment type' }).optional(),
  salaryRangeMin: z.number().positive('Salary range minimum must be positive').optional(),
  salaryRangeMax: z.number().positive('Salary range maximum must be positive').optional(),
  requirements: z.string().optional(),
});

const createJobApplicationSchema = z.object({
  jobPostingId: z.number().int('Job posting ID must be an integer').min(1, 'Job posting ID is required'),
  applicantName: z.string().min(2, 'Applicant name must be at least 2 characters'),
  applicantEmail: z.email('Invalid email format'),
  applicantPhone: z.string().min(7, 'Phone number must be at least 7 characters'),
  resumeUrl: z.url('Invalid URL format').optional().nullable(),
  coverLetter: z.string().optional().nullable(),
  salaryExpectation: z.number().positive('Salary expectation must be positive').optional().nullable(),
});

const updateApplicationStatusSchema = z.object({
  status: z
    .enum(['applied', 'under_review', 'interview_scheduled', 'interviewed', 'offered', 'hired', 'rejected'], {
      message: 'Invalid status',
    })
    .optional(),
  rating: z.number().min(1, 'Rating must be at least 1').max(5, 'Rating must be at most 5').optional(),
});

const scheduleInterviewSchema = z.object({
  interviewDate: z.iso.date('Invalid interview date format'),
  interviewNotes: z.string().optional(),
});

export const jobPostingIdParamSchema = z.object({
  id: z
    .string()
    .refine((val) => !isNaN(Number(val)), { message: 'Job posting ID must be a number' })
    .transform(Number),
});

const jobApplicationIdParamSchema = z.object({
  id: z
    .string()
    .refine((val) => !isNaN(Number(val)), { message: 'Job application ID must be a number' })
    .transform(Number),
});

const jobPostingIdRouteParamSchema = z.object({
  jobPostingId: z
    .string()
    .refine((val) => !isNaN(Number(val)), { message: 'Job posting ID must be a number' })
    .transform(Number),
});

const validate =
  (schema: z.ZodObject<any>, source: 'body' | 'params' | 'query' = 'body') =>
  (req: Request, res: Response, next: NextFunction) => {
    schema.parse(req[source]);
    next();
  };

const validateCreateJobPosting = validate(createJobPostingSchema, 'body');
const validateUpdateJobPosting = validate(updateJobPostingSchema, 'body');
const validateJobPostingIdParam = validate(jobPostingIdParamSchema, 'params');
const validateCreateJobApplication = validate(createJobApplicationSchema, 'body');
const validateUpdateApplicationStatus = validate(updateApplicationStatusSchema, 'body');
const validateScheduleInterview = validate(scheduleInterviewSchema, 'body');
const validateJobApplicationIdParam = validate(jobApplicationIdParamSchema, 'params');
const validateJobPostingIdRouteParam = validate(jobPostingIdRouteParamSchema, 'params');

export {
  validateCreateJobApplication,
  validateCreateJobPosting,
  validateJobApplicationIdParam,
  validateJobPostingIdParam,
  validateJobPostingIdRouteParam,
  validateScheduleInterview,
  validateUpdateApplicationStatus,
  validateUpdateJobPosting,
};
