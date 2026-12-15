import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/api-error';
import { logger } from '../../utils/logger';
import { EmployeeRepository } from '../employee/employee.repository';
import { getElevatedPermissions } from '../permissions';
import { JobRoleRepository } from '../job-role/job-role.repository';
import { AuthUtil, TOKEN_FINGERPRINT_COOKIE_NAME } from './auth.utils';
import { TokenUtil } from './token.util';
import { userRepository } from '../users/user.repository.provider';
import { exitAccountDeactivationService } from '../exit/exit-account-deactivation.provider';

const validateAuthToken = async (req: Request, res: Response, next: NextFunction) => {
  const { authorization } = req.headers;

  if (!authorization) {
    logger.error(`${req.requestId}: Authentication failed. Missing authorization header.`);
    throw ApiError.unauthenticated('Authentication failed');
  }

  const bearerToken = authorization.split(' ')[1];
  const tokenFingerprint = req.cookies[TOKEN_FINGERPRINT_COOKIE_NAME];

  if (!tokenFingerprint) {
    logger.error(`${req.requestId}: Authentication failed. Token fingerprint is missing.`);
    throw ApiError.unauthenticated('Missing user context cookie');
  }

  const decodedToken = TokenUtil.decodeToken(bearerToken);

  if (!decodedToken) {
    logger.error(`${req.requestId}: Authentication failed. Token validation failed.`);
    throw ApiError.unauthenticated('Authentication failed');
  }

  const expectedFingerprintHash = decodedToken.ctx;
  const actualFingerPrintHash = AuthUtil.hashUserContext(tokenFingerprint);

  if (expectedFingerprintHash !== actualFingerPrintHash) {
    logger.error(`${req.requestId}: Authentication failed. Token fingerprint validation failed.`);
    throw ApiError.unauthenticated('Authentication failed');
  }

  let user = await userRepository.readById(decodedToken.sub);
  if (user?.employeeId) {
    await exitAccountDeactivationService.processForUser(Number(decodedToken.sub));
    user = await userRepository.readById(decodedToken.sub);
  }

  if (!user) {
    logger.error(`${req.requestId}: Authentication failed. User not found.`);
    throw ApiError.unauthenticated('Authentication failed');
  }

  if (user.status !== 'ACTIVE') {
    throw ApiError.unauthenticated('User is inactive');
  }
  if (decodedToken.ver !== user.accessVersion) {
    throw ApiError.unauthenticated('Authentication failed');
  }

  const userEmployeeRecord = user.employeeId ? await EmployeeRepository.readMiniById(user.employeeId) : null;
  const isSupervisorSearchResult = userEmployeeRecord?.id
    ? await EmployeeRepository.readWithNoCompany({
        filters: { supervisorId: userEmployeeRecord.id },
        rows: 1,
        page: 1,
      })
    : null;
  const jobRolePermissions = userEmployeeRecord?.jobRoleId
    ? await JobRoleRepository.getJobRolePermissions(userEmployeeRecord.jobRoleId)
    : [];
  const elevatedPermissions = getElevatedPermissions(user.profileType, user.permissionSet);
  const permissions = [...new Set([...jobRolePermissions, ...elevatedPermissions])];

  const isUserAdmin = user.profileType === 'ADMIN' && String(user.permissionSet) === 'USER_ADMIN';

  req.user = {
    id: user.id,
    email: user.email,
    profileType: user.profileType,
    permissionSet: user.permissionSet,
    permissions,
    isSupervisor: !!isSupervisorSearchResult?.rows[0],
    isUserAdmin,
  };

  if (userEmployeeRecord) {
    req.user.employeeRecord = userEmployeeRecord;
  }
  next();
};

const isActive = async (req: Request, _res: Response, next: NextFunction) => {
  const userId = req?.user?.id;

  if (!userId) {
    throw ApiError.unauthenticated('Authentication failed');
  }

  const user = await userRepository.readById(userId);

  if (!user) {
    throw ApiError.notFound('User not found');
  }

  if (!['ACTIVE'].includes(user.status)) {
    throw ApiError.unauthenticated('User is inactive');
  }

  next();
};

export { isActive, validateAuthToken };
