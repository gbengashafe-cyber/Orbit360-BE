import type { Request } from 'express';
import { ApiError } from '../../utils/api-error';

export interface AuthenticatedUser {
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
}

export const requireUser = (req: Request): AuthenticatedUser => {
  if (!req.user) {
    throw ApiError.unauthenticated('Authentication required');
  }
  return req.user;
};
