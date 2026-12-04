import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';

export const DISCIPLINARY_PERMISSIONS = {
  initiate: 'INITIATE_DISCIPLINARY',
  view: 'VIEW_DISCIPLINARY',
  manage: 'MANAGE_DISCIPLINARY',
  approve: 'APPROVE_DISCIPLINARY',
  administer: 'ADMINISTER_DISCIPLINARY',
} as const;

const has = (req: Request, permissions: string[]) => {
  const granted = (req.user?.permissions ?? []).map((permission) => permission.toUpperCase());
  return permissions.some((permission) => granted.includes(permission));
};

export const requireDisciplinaryPermission =
  (...permissions: string[]) =>
  (_req: Request, _res: Response, next: NextFunction) => {
    if (!has(_req, permissions)) throw ApiError.forbidden('You are not authorized to access this disciplinary operation');
    next();
  };

export const canUseDisciplinaryPermission = has;
