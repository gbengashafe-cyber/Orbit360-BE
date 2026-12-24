import { movementRequests } from './features/staff-movement/staff-movement.routes';
import { staffMovementConfigurationRoutes } from './features/staff-movement/staff-movement.configuration';
import compression from 'compression';
import config from 'config';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { randomUUID } from 'node:crypto';
import path from 'path';
import swaggerUi from 'swagger-ui-express';
import { auditLogRoutes } from './audit-log/audit-log.routes';
import { swaggerSpec } from './config/swagger';
import { dashboardRoutes } from './dashboard/dashboard.routes';
import { hrDashboardRoutes } from './dashboard/hr-dashboard/dashboard.routes';
import { authRoutes } from './features/authentication/auth.routes';
import { companyRoutes } from './features/company/company.routes';
import { complaintRoutes } from './features/complaints/complaint.routes';
import { departmentRoutes } from './features/department/department.routes';
import { employeeRoutes } from './features/employee/employee.routes';
import { exitRoutes } from './features/exit/exit.routes';
import { hrDocumentRoutes } from './features/hr-document/hr-document.routes';
import { HRDocumentController } from './features/hr-document/hr-document.controller';
import { jobRoleRoutes } from './features/job-role/job-role.routes';
import { leaveRoutes } from './features/leave/leave.routes';
import { loanTypeRoutes } from './features/loans/loan-types/loan-types.routes';
import { loanRoutes } from './features/loans/loan.routes';
import { notificationRoutes } from './features/notifications/notification.routes';
import { onboardingRoutes } from './features/onboarding/onboarding.routes';
import { payrollRoutes } from './features/payroll/payroll.routes';
import { payrollReportRoutes } from './features/payroll/reports/payroll-report.routes';
import { performanceRoutes } from './features/performance/performance.routes';
import { recruitmentRoutes } from './features/recruitment/recruitment.routes';
import { trainingRequestRoutes } from './features/training/training-request.routes';
import { userRoutes } from './features/users/user.router';
import { authorizationRoutes } from './pending-authorization/pending-authorization.routes';
import { validateAuthToken } from './features/authentication/auth.middleware';
import { ApiError } from './utils/api-error';
import { globalErrorHandler } from './utils/global-error-handler';
import { logger } from './utils/logger';
import { parsePageAndLimitNumber, parseQueryParams, parseSearchQuery } from './utils/request-query-parser';

const app = express();

app.use(helmet());
app.disable('x-powered-by');
app.use(compression());
app.disable('etag');

// Assign unique Id to all requests to match requests to responses in the log
app.use((req: Request, res, next) => {
  req.requestId = randomUUID();
  next();
});

const parseIp = (req: Request) =>
  (Array.isArray(req.headers['x-forwarded-for']) ? req.headers['x-forwarded-for'][0] : req.headers['x-forwarded-for'])
    ?.split(',')
    .shift() || req.socket?.remoteAddress;

app.use(function (req: Request, res: Response, next: NextFunction) {
  req.requestIp = parseIp(req);
  req.requestPath = req?.baseUrl + req?.path;
  next();
});

morgan.token('requestId', function getId(req) {
  return req.requestId;
});

morgan.token('requestIp', function getId(req) {
  return req.requestIp;
});

morgan.token('path', function getId(req) {
  return req.requestPath;
});

// Access logging
app.use(
  morgan(
    '{"timestamp": ":date[iso]", "requestId": ":requestId", "protocol": "HTTP/:http-version", "clientIp": ":requestIp", "method": ":method", "path": ":path", "responseTimeInMs": ":response-time[digits]", "statusCode": :status, "referer": ":referrer", "contentLength": :res[content-length], "userAgent": ":user-agent"}',
    {
      stream: {
        write: (message: string) => {
          logger.http(message.trim());
        },
      },
    },
  ),
);

app.use(cookieParser());

app.use(
  '/documents',
  validateAuthToken,
  HRDocumentController.allowLegacyFile,
  express.static(path.join(process.cwd(), 'public/documents')),
);

app.use(
  express.json({
    limit: '1mb',
    strict: false,
    verify: (req: Request, res, buf) => {
      if (buf.toString().trim() === 'null' || buf.toString().trim() === 'undefined') {
        req.body = {};
      }
    },
  }),
);

app.use(express.urlencoded({ limit: '1mb', extended: true }));

const allowedOrigins = config.get<string | string[]>('allowedOrigins');
app.use(
  cors({
    origin: allowedOrigins,
    optionsSuccessStatus: 200,
    credentials: true,
  }),
);

app.use((req: Request, res: Response, next: NextFunction) => {
  // handle case where request body is empty
  req.body = req.body ?? {};
  const { page, rows } = req.query;
  req.pagination = parsePageAndLimitNumber(page, rows);
  req.parsedQuery = parseQueryParams(req.query);
  req.parsedSearchQuery = parseSearchQuery(req.query);

  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/v1/complaints', complaintRoutes);
app.use('/api/v1/leaves', leaveRoutes);
app.use('/api/v1/exits', exitRoutes);
app.use('/api/v1/hr-documents', hrDocumentRoutes);
app.use('/api/v1/onboardings', onboardingRoutes);
app.use('/api/v1/recruitment', recruitmentRoutes);
app.use('/api/v1/training-requests', trainingRequestRoutes);
app.use('/api/v1/payrolls/uploads', payrollReportRoutes);
app.use('/api/v1/performance', performanceRoutes);
app.use('/api/v1/payrolls', payrollRoutes);
app.use('/api/v1/companies', companyRoutes);
app.use('/api/v1/departments', departmentRoutes);
app.use('/api/v1/job-roles', jobRoleRoutes);
app.use('/api/v1/employees', employeeRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/audit-logs', auditLogRoutes);
app.use('/api/v1/loans/types', loanTypeRoutes);
app.use('/api/v1/loans', loanRoutes);
app.use('/api/v1/hr-dashboard', hrDashboardRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/pending-authorization', authorizationRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/staff-movement/requests', movementRequests);
app.use('/api/v1/staff-movement/configuration', staffMovementConfigurationRoutes);

// Swagger Documentation
app.use(
  '/api-docs',
  swaggerUi.serve,
  swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'Orbit360 HR API Docs',
  }),
);

// Health check
app.get('/api/healthz', (req: Request, res: Response) => {
  // eslint-disable-next-line custom/enforce-standard-response
  res.json({ status: 'ok', success: true, timestamp: new Date().toISOString() });
});

app.use((req: Request, res: Response, next: NextFunction) => {
  next(ApiError.notFound('Resource not found'));
});

app.use(globalErrorHandler);

export { app };
