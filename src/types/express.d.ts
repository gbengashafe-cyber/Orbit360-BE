import 'express';
import { ParsedQs } from 'qs';

declare module 'express-serve-static-core' {
  interface Request {
    requestId: string;
    requestIp?: string;
    requestPath?: string;
    user?: {
      id: number;
      email: string;
      profileType: string;
      permissionSet: string | null;
      permissions: string[];
      employeeRecord?: {
        id: number;
        supervisorId: number | null;
        jobRoleId: number;
        departmentId: number;
        [key: string]: any;
      };
      isSupervisor: boolean;
      isUserAdmin: boolean;
      isHr: boolean;
    };
    pagination: { page: number; rows: number };
    parsedQuery: ParsedQs;
    parsedSearchQuery: string | undefined;
    validatedBody: { [key: string]: any };
  }
}

declare module 'http' {
  interface IncomingMessage {
    requestId?: string;
    requestIp?: string;
    requestPath?: string;
  }
}
