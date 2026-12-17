import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { ApprovalUtil } from '../../utils/approval.util';
import { logger } from '../../utils/logger';
import { JobApplication } from '../job-application/job-application.model';
import { NotificationService } from '../notifications/notification.service';
import { Applicant } from './applicant.model';
import { JobPosting } from './job-posting.model';
import { createJobPostingSchema, jobPostingIdParamSchema } from './recruitment.validators';

// ============ Job Posting Controller ============
export class JobPostingController {
  static async getAll(req: Request, res: Response, next: NextFunction) {
    try {
      const { page = 1, rows = 10 } = req.pagination || {};
      const offset = ((page as number) - 1) * (rows as number);
      const { status } = req.query;

      const whereClause: any = {};
      if (status) {
        whereClause.status = status;
      }
      const canViewReviewNotes = req.user?.permissions?.some((permission) =>
        ['APPROVE_JOB_POSTINGS', 'MANAGE_JOB_POSTINGS'].includes(permission),
      );

      const { count, rows: postings } = await JobPosting.findAndCountAll({
        where: whereClause,
        attributes: canViewReviewNotes ? undefined : { exclude: ['reviewerComment'] },
        limit: rows as number,
        offset,
        order: [['posted_date', 'DESC']],
      });

      res.json(
        apiResponse({
          data: postings,
          message: '',
          pagination: { total: count, page, rows, pages: Math.ceil(count / (rows as number)) },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching job postings: ${error}`);
      next(error);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const canViewReviewNotes = req.user?.permissions?.some((permission) =>
        ['APPROVE_JOB_POSTINGS', 'MANAGE_JOB_POSTINGS'].includes(permission),
      );
      const posting = await JobPosting.findByPk(id, {
        attributes: canViewReviewNotes ? undefined : { exclude: ['reviewerComment'] },
      });

      if (!posting) {
        throw ApiError.notFound(`Job posting with ID ${id} not found`);
      }
      res.json(apiResponse({ data: posting, message: '' }));
    } catch (error) {
      logger.error(`Error fetching job posting: ${error}`);
      next(error);
    }
  }

  static async create(req: Request, res: Response) {
    const payload = createJobPostingSchema.parse(req.body);

    const posting = await JobPosting.create({
      title: payload.title,
      description: payload.description,
      department: payload.department,
      location: payload.location,
      employment_type: payload.employmentType || 'full_time',
      salary_range_min: payload.salaryRangeMin || 0,
      salary_range_max: payload.salaryRangeMax || 0,
      requirements: payload.requirements || '',
      posted_date: new Date(),
      status: 'PENDING_APPROVAL',
      created_by: req.user?.id,
    });

    await NotificationService.notify('RECRUITMENT_AUTHORIZATION', { recordId: posting.id, userId: posting.created_by });
    res
      .status(201)
      .json(
        apiResponse({ data: posting, message: `Job posting '${payload.title}' created successfully and is pending approval` }),
      );
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const posting = await JobPosting.findByPk(id, { attributes: { exclude: ['reviewerComment'] } });
      if (!posting) {
        throw ApiError.notFound(`Job posting with ID ${id} not found`);
      }

      if (posting.status === 'CLOSED') {
        throw ApiError.badRequest('Cannot update a closed job posting');
      }

      const oldTitle = posting.title;
      await posting.update(req.body, {
        fields: [
          'title',
          'description',
          'department',
          'location',
          'employment_type',
          'salary_range_min',
          'salary_range_max',
          'requirements',
        ],
      });
      res.json(apiResponse({ data: posting, message: `Job posting '${oldTitle}' updated successfully` }));
    } catch (error) {
      logger.error(`Error updating job posting: ${error}`);
      next(error);
    }
  }

  static async approve(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = jobPostingIdParamSchema.parse(req.params);

      if (!req.user?.id) {
        throw ApiError.badRequest('Approver ID is required');
      }

      const posting = await JobPosting.findByPk(id);
      if (!posting) {
        throw ApiError.notFound(`Job posting with ID ${id} not found`);
      }

      if (posting.status !== 'PENDING_APPROVAL') {
        throw ApiError.badRequest(`Job posting cannot be approved when status is '${posting.status}'`);
      }

      const changes = {
        status: 'ACTIVE',
        approved_by: req.user?.id,
        approved_date: new Date(),
        reviewerComment: ApprovalUtil.parseComment(req.body, 'APPROVED'),
      } as const;
      const [updated] = await JobPosting.update(changes, { where: { id, status: 'PENDING_APPROVAL' } });
      if (!updated) {
        throw ApiError.conflict('Job posting already processed.');
      }
      posting.set(changes);
      if (posting.created_by) {
        await NotificationService.notify('RECRUITMENT_APPROVED', { recordId: posting.id, userId: posting.created_by });
      }

      res.json(apiResponse({ data: posting, message: `Job posting '${posting.title}' approved and is now active` }));
    } catch (error) {
      logger.error(`Error approving job posting: ${error}`);
      next(error);
    }
  }

  static async reject(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const posting = await JobPosting.findByPk(id);
      if (!posting) {
        throw ApiError.notFound(`Job posting with ID ${id} not found`);
      }

      if (posting.status === 'ACTIVE' || posting.status === 'CLOSED') {
        throw ApiError.badRequest(`Cannot reject job posting with status '${posting.status}'`);
      }

      const reviewerComment = ApprovalUtil.parseComment(req.body, 'REJECTED');
      if (posting.status !== 'REJECTED') {
        const [updated] = await JobPosting.update(
          { status: 'REJECTED', reviewerComment },
          { where: { id: posting.id, status: posting.status } },
        );
        if (!updated) {
          throw ApiError.conflict('Job posting already processed.');
        }
        posting.set({ status: 'REJECTED', reviewerComment });
        if (posting.created_by) {
          await NotificationService.notify('RECRUITMENT_REJECTED', { recordId: posting.id, userId: posting.created_by });
        }
      }
      res.json(apiResponse({ data: posting, message: `Job posting '${posting.title}' rejected successfully` }));
    } catch (error) {
      logger.error(`Error rejecting job posting: ${error}`);
      next(error);
    }
  }

  static async closeRole(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const posting = await JobPosting.findByPk(id, { attributes: { exclude: ['reviewerComment'] } });
      if (!posting) {
        throw ApiError.notFound(`Job posting with ID ${id} not found`);
      }

      if (posting.status !== 'ACTIVE') {
        throw ApiError.badRequest(`Only active job postings can be closed. Current status: '${posting.status}'`);
      }

      await posting.update({ status: 'CLOSED', closedDate: new Date() });
      res.json(apiResponse({ data: posting, message: `Job posting '${posting.title}' closed successfully` }));
    } catch (error) {
      logger.error(`Error closing job role: ${error}`);
      next(error);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const posting = await JobPosting.findByPk(id);
      if (!posting) {
        throw ApiError.notFound(`Job posting with ID ${id} not found`);
      }

      if (posting.status === 'ACTIVE' || posting.status === 'CLOSED') {
        throw ApiError.badRequest(`Cannot delete job posting with status '${posting.status}'`);
      }

      const postingTitle = posting.title;
      await posting.destroy();
      res.json(apiResponse({ message: `Job posting '${postingTitle}' deleted successfully`, data: {} }));
    } catch (error) {
      logger.error(`Error deleting job posting: ${error}`);
      next(error);
    }
  }

  static async getDashboardStats(req: Request, res: Response, next: NextFunction) {
    try {
      // Active Jobs count
      const activeJobs = await JobPosting.count({
        where: { status: 'ACTIVE' },
      });

      // Total Applications count
      const totalApplications = await JobApplication.count();

      // Pending Interviews count
      const pendingInterviews = await JobApplication.count({
        where: { status: 'interview_scheduled' },
      });

      // Hire Rate calculation
      const hiredCount = await JobApplication.count({
        where: { status: 'hired' },
      });

      const hireRate = totalApplications > 0 ? Math.round((hiredCount / totalApplications) * 100) : 0;

      res.json(
        apiResponse({
          data: {
            activeJobs,
            totalApplications,
            pendingInterviews,
            hireRate,
            hiredCount,
          },
          message: '',
        }),
      );
    } catch (error) {
      logger.error(`Error fetching recruitment dashboard stats: ${error}`);
      next(error);
    }
  }
}

// ============ Job Application Controller ============
export class JobApplicationController {
  static async getAll(req: Request, res: Response, next: NextFunction) {
    try {
      const { page = 1, rows = 10 } = req.pagination || {};
      const offset = ((page as number) - 1) * (rows as number);
      const { status, jobPostingId } = req.query;

      const whereClause: any = {};
      if (status) {
        whereClause.status = status;
      }
      if (jobPostingId) {
        whereClause.job_posting_id = jobPostingId;
      }

      const { count, rows: applications } = await JobApplication.findAndCountAll({
        where: whereClause,
        limit: rows as number,
        offset,
        order: [['applied_date', 'DESC']],
      });

      res.json(
        apiResponse({
          data: applications,
          message: '',
          pagination: { total: count, page, rows, pages: Math.ceil(count / (rows as number)) },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching job applications: ${error}`);
      next(error);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const application = await JobApplication.findByPk(id);
      if (!application) {
        throw ApiError.notFound('Job application not found');
      }
      res.json(apiResponse({ data: application, message: '' }));
    } catch (error) {
      logger.error(`Error fetching job application: ${error}`);
      next(error);
    }
  }

  static async getByJobPosting(req: Request, res: Response, next: NextFunction) {
    try {
      const { jobPostingId } = req.params;
      const { page = 1, rows = 10 } = req.pagination || {};
      const offset = ((page as number) - 1) * (rows as number);

      const { count, rows: applications } = await JobApplication.findAndCountAll({
        where: { job_posting_id: jobPostingId },
        include: [{ model: Applicant, as: 'applicant' }],
        limit: rows as number,
        offset,
        order: [['applied_date', 'DESC']],
      });

      res.json(
        apiResponse({
          data: applications,
          message: '',
          pagination: { total: count, page, rows, pages: Math.ceil(count / (rows as number)) },
        }),
      );
    } catch (error) {
      logger.error(`Error fetching job applications: ${error}`);
      next(error);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const {
        jobPostingId,
        applicantId,
        applicantName,
        applicantEmail,
        applicantPhone,
        resumeUrl,
        coverLetter,
        salaryExpectation,
      } = req.body;

      if (!jobPostingId) {
        throw ApiError.badRequest('Job posting ID is required');
      }

      const jobPosting = await JobPosting.findByPk(jobPostingId);
      if (!jobPosting) {
        throw ApiError.notFound(`Job posting with ID ${jobPostingId} not found`);
      }

      let finalApplicantId = applicantId;

      // If applicant_id is provided, use existing applicant
      if (applicantId) {
        const existingApplicant = await Applicant.findByPk(applicantId);
        if (!existingApplicant) {
          throw ApiError.notFound(`Applicant with ID ${applicantId} not found`);
        }
      }
      // Otherwise, create new applicant or reuse by email
      else {
        if (!applicantName) {
          throw ApiError.badRequest('Applicant name is required');
        }
        if (!applicantEmail) {
          throw ApiError.badRequest('Applicant email is required');
        }
        if (!applicantPhone) {
          throw ApiError.badRequest('Applicant phone is required');
        }

        // Check if applicant already exists by email
        let applicant = await Applicant.findOne({ where: { email: applicantEmail } });

        if (!applicant) {
          // Create new applicant
          applicant = await Applicant.create({
            name: applicantName,
            email: applicantEmail,
            phone: applicantPhone,
            resume_url: resumeUrl,
            cover_letter: coverLetter,
            salary_expectation: salaryExpectation,
            source: 'manual',
          });
        } else {
          // Update existing applicant with new info if provided
          if (resumeUrl) {
            applicant.resume_url = resumeUrl;
          }
          if (coverLetter) {
            applicant.cover_letter = coverLetter;
          }
          if (salaryExpectation) {
            applicant.salary_expectation = salaryExpectation;
          }
          await applicant.save();
        }

        finalApplicantId = applicant.id;
      }

      // Check if this applicant has already applied for this job
      const existingApplication = await JobApplication.findOne({
        where: { job_posting_id: jobPostingId, applicant_id: finalApplicantId },
      });
      if (existingApplication) {
        throw ApiError.conflict(`This applicant has already applied for this job posting`);
      }

      // Fetch applicant data for denormalization
      const applicant = await Applicant.findByPk(finalApplicantId);
      if (!applicant) {
        throw ApiError.notFound(`Applicant with ID ${finalApplicantId} not found`);
      }

      // Create job application
      const application = await JobApplication.create({
        job_posting_id: jobPostingId,
        applicant_id: finalApplicantId,
        applicant_name: applicant.name,
        applicant_email: applicant.email,
        applicant_phone: applicant.phone,
        resume_url: applicant.resume_url,
        cover_letter: applicant.cover_letter,
        salary_expectation: applicant.salary_expectation,
        applied_date: new Date(),
        status: 'applied',
      });

      res.status(201).json(
        apiResponse({
          data: { ...application.toJSON(), applicant },
          message: 'Applicant added successfully',
        }),
      );
    } catch (error) {
      logger.error(`Error creating job application: ${error}`);
      next(error);
    }
  }

  static async updateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { status } = req.body;

      if (!status) {
        throw ApiError.badRequest('Status is required');
      }

      const application = await JobApplication.findByPk(id);
      if (!application) {
        throw ApiError.notFound(`Job application with ID ${id} not found`);
      }

      const validStatuses = ['applied', 'under_review', 'interview_scheduled', 'interviewed', 'offered', 'hired', 'rejected'];
      if (!validStatuses.includes(status)) {
        throw ApiError.badRequest(`Invalid status. Allowed values: ${validStatuses.join(', ')}`);
      }

      const oldStatus = application.status;
      await application.update({ status });

      res.json(
        apiResponse({
          data: application,
          message: `Applicant status updated from '${oldStatus}' to '${status}' successfully`,
        }),
      );
    } catch (error) {
      logger.error(`Error updating job application: ${error}`);
      next(error);
    }
  }

  static async scheduleInterview(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { interviewDate, interviewNotes } = req.body;

      if (!interviewDate) {
        throw ApiError.badRequest('Interview date is required');
      }

      const application = await JobApplication.findByPk(id);
      if (!application) {
        throw ApiError.notFound(`Job application with ID ${id} not found`);
      }

      if (application.status === 'rejected' || application.status === 'hired') {
        throw ApiError.badRequest(`Cannot schedule interview for applicant with status: ${application.status}`);
      }

      await application.update({ status: 'interview_scheduled', interview_date: interviewDate, interview_notes: interviewNotes });
      res.json(
        apiResponse({
          data: application,
          message: `Interview scheduled for ${new Date(interviewDate).toLocaleDateString()} successfully`,
        }),
      );
    } catch (error) {
      logger.error(`Error scheduling interview: ${error}`);
      next(error);
    }
  }

  static async sendOffer(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const application = await JobApplication.findByPk(id);
      if (!application) {
        throw ApiError.notFound(`Job application with ID ${id} not found`);
      }

      if (application.status === 'rejected') {
        throw ApiError.badRequest('Cannot send offer to rejected applicant');
      }

      await application.update({ status: 'offered' });
      res.json(
        apiResponse({
          data: application,
          message: `Offer sent to ${application.applicant_name} successfully`,
        }),
      );
    } catch (error) {
      logger.error(`Error sending offer: ${error}`);
      next(error);
    }
  }

  static async hire(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const application = await JobApplication.findByPk(id);
      if (!application) {
        throw ApiError.notFound(`Job application with ID ${id} not found`);
      }

      if (application.status === 'rejected') {
        throw ApiError.badRequest('Cannot hire rejected applicant');
      }

      await application.update({ status: 'hired' });
      res.json(
        apiResponse({
          data: application,
          message: `${application.applicant_name} hired successfully`,
        }),
      );
    } catch (error) {
      logger.error(`Error hiring applicant: ${error}`);
      next(error);
    }
  }

  static async reject(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const application = await JobApplication.findByPk(id);
      if (!application) {
        throw ApiError.notFound(`Job application with ID ${id} not found`);
      }

      if (application.status === 'hired') {
        throw ApiError.badRequest('Cannot reject applicant who is already hired');
      }

      await application.update({ status: 'rejected' });
      res.json(
        apiResponse({
          data: application,
          message: `${application.applicant_name} rejected successfully`,
        }),
      );
    } catch (error) {
      logger.error(`Error rejecting applicant: ${error}`);
      next(error);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const application = await JobApplication.findByPk(id);
      if (!application) {
        throw ApiError.notFound(`Job application with ID ${id} not found`);
      }

      if (application.status === 'hired') {
        throw ApiError.badRequest('Cannot delete application for hired applicant');
      }

      const applicantName = application.applicant_name;
      await application.destroy();
      res.json(
        apiResponse({
          message: `Application for ${applicantName} deleted successfully`,
          data: {},
        }),
      );
    } catch (error) {
      logger.error(`Error deleting job application: ${error}`);
      next(error);
    }
  }

  static async getPipeline(req: Request, res: Response, next: NextFunction) {
    try {
      const { jobPostingId } = req.params;

      if (!jobPostingId) {
        throw ApiError.badRequest('Job posting ID is required');
      }

      // Verify job posting exists
      const jobPosting = await JobPosting.findByPk(jobPostingId);
      if (!jobPosting) {
        throw ApiError.notFound(`Job posting with ID ${jobPostingId} not found`);
      }

      // Fetch all applications for this job posting
      const applications = await JobApplication.findAll({
        where: { job_posting_id: jobPostingId },
        order: [['applied_date', 'DESC']],
      });

      // Group applications by pipeline stages
      const pipeline = {
        submitted: applications.filter((app) => app.status === 'applied'),
        under_review: applications.filter((app) => app.status === 'under_review'),
        shortlisted: applications.filter((app) => app.status === 'interviewed'),
        interview_scheduled: applications.filter((app) => app.status === 'interview_scheduled'),
      };

      res.json(
        apiResponse({
          data: {
            jobPosting: {
              id: jobPosting.id,
              title: jobPosting.title,
            },
            pipeline,
            summary: {
              submitted: pipeline.submitted.length,
              under_review: pipeline.under_review.length,
              shortlisted: pipeline.shortlisted.length,
              interview_scheduled: pipeline.interview_scheduled.length,
              total: applications.length,
            },
          },
          message: '',
        }),
      );
    } catch (error) {
      logger.error(`Error fetching application pipeline: ${error}`);
      next(error);
    }
  }
}
