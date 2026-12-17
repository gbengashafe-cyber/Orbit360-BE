import { NextFunction, Request, Response } from 'express';
import { InferAttributes } from 'sequelize';
import { AuditLog } from '../../audit-log/audit-log.model';
import { env } from '../../config/env';
import { db } from '../../db';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { logger } from '../../utils/logger';
import { EmployeeRepository } from '../employee/employee.repository';
import { exitAccountDeactivationService } from '../exit/exit-account-deactivation.provider';
import { User } from '../users/user.model';
import { userRepository } from '../users/user.repository.provider';
import { AuthUtil, REFRESH_TOKEN_COOKIE_NAME, TOKEN_FINGERPRINT_COOKIE_NAME } from './auth.utils';
import { loginAttemptService } from './login-attempt.provider';
import { RefreshTokenRepository } from './refresh-token.repository';
import { REFRESH_TOKEN_EXPIRY, RefreshTokenPayload, TokenUtil } from './token.util';

export class AuthController {
  static readonly login = (req: Request, res: Response) =>
    env.AUTH_METHOD === 'LDAP' ? AuthController.ldapLogin(req, res) : AuthController.passwordLogin(req, res);

  private static async handleUserLogin({
    res,
    user,
    updateLastLoginDate = false,
  }: {
    res: Response;
    user: Pick<InferAttributes<User>, 'id' | 'email' | 'status' | 'accessVersion'>;
    updateLastLoginDate?: boolean;
  }) {
    if (!['ACTIVE'].includes(user.status)) {
      throw ApiError.unauthenticated('User is inactive');
    }
    const userContext = AuthUtil.generateUserContext();
    const userContextHash = AuthUtil.hashUserContext(userContext);

    const accessToken = TokenUtil.generateToken({
      sub: String(user.id),
      ctx: userContextHash,
      ver: user.accessVersion,
    });

    const refreshTokenId = crypto.randomUUID();
    const refreshToken = TokenUtil.generateRefreshToken({
      sub: String(user.id),
      ctx: userContextHash,
      ver: user.accessVersion,
      rid: refreshTokenId,
    });

    await db.transaction(async (transaction) => {
      const currentUser = await User.findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE });
      const accountChanged = !currentUser || currentUser.status !== 'ACTIVE' || currentUser.accessVersion !== user.accessVersion;
      if (accountChanged) {
        throw ApiError.unauthenticated('Authentication failed');
      }
      await RefreshTokenRepository.save(
        {
          id: refreshTokenId,
          userId: user.id,
          contextHash: userContextHash,
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRY * 1000),
        },
        { transaction },
      );

      if (updateLastLoginDate) {
        await currentUser.update({ lastLoginDate: new Date(), failedLoginAttempts: 0 }, { transaction });
        await AuditLog.create(
          {
            action: 'LOGIN',
            entity: 'user',
            entityId: String(user.id),
            userId: user.id,
            description: 'Login was successful',
          },
          { transaction },
        );
      }
    });
    res.cookie(TOKEN_FINGERPRINT_COOKIE_NAME, userContext, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      maxAge: REFRESH_TOKEN_EXPIRY * 1000,
      path: '/',
    });
    res.cookie(REFRESH_TOKEN_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      maxAge: REFRESH_TOKEN_EXPIRY * 1000,
      path: '/',
    });
    const decoded = TokenUtil.decodeToken(accessToken);

    return res.json(
      apiResponse({
        message: 'Login successful',
        data: { accessToken, expiresAt: decoded?.exp ?? 0 * 1000 },
      }),
    );
  }

  static readonly ldapLogin = async (req: Request, res: Response) => {
    await this.authenticate(req, res, 'LDAP');
  };

  static async getCurrentUser(req: Request, res: Response, next: NextFunction) {
    try {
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

      const userEmployeeRecord = user.employeeId ? await EmployeeRepository.readMiniById(user.employeeId) : null;

      const isHR =
        userEmployeeRecord?.department?.name?.toUpperCase() === 'GROUP - HUMAN RESOURCES' ||
        (user.profileType === 'ADMIN' && user.permissionSet && user.permissionSet === 'USER_ADMIN');
      const isSupervisorSearchResult = userEmployeeRecord?.id
        ? await EmployeeRepository.readWithNoCompany({
            filters: { supervisorId: userEmployeeRecord.id },
            rows: 1,
            page: 1,
          })
        : null;

      const userData = {
        ...user,
        isHR,
        isAdmin: req.user?.isUserAdmin,
        employeeData: userEmployeeRecord ?? {},
        isSupervisor: !!isSupervisorSearchResult?.rows?.[0],
        permissions: req.user?.permissions || [],
      };
      res.json(apiResponse({ data: userData, message: 'Fetched current user successfully' }));
    } catch (error) {
      logger.error(`Error fetching user: ${error}`);
      next(error);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction) {
    const refreshToken = req.cookies[REFRESH_TOKEN_COOKIE_NAME];
    if (refreshToken) {
      const decoded = TokenUtil.decodeToken(refreshToken) as RefreshTokenPayload;

      if (decoded?.rid) {
        await RefreshTokenRepository.revoke(decoded.rid);
      }
    }

    try {
      res.clearCookie(TOKEN_FINGERPRINT_COOKIE_NAME, {
        path: '/',
        secure: true,
        sameSite: 'strict',
      });
      res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, {
        path: '/',
        secure: true,
        sameSite: 'strict',
      });
      res.status(204).json(apiResponse({ message: 'Logged out successfully', data: {} }));
    } catch (error) {
      logger.error(`Error during logout: ${error}`);
      next(error);
    }
  }

  static readonly passwordLogin = async (req: Request, res: Response) => {
    await this.authenticate(req, res, 'LOCAL');
  };

  private static async authenticate(req: Request, res: Response, method: 'LOCAL' | 'LDAP') {
    const { email, password } = req.body;
    const invalidCredentials = typeof email !== 'string' || typeof password !== 'string' || !email || !password;
    if (invalidCredentials) {
      throw ApiError.unauthenticated('Email and password is required');
    }
    const user = await loginAttemptService.authenticate({ email, password, method });
    if (!user) {
      throw ApiError.unauthenticated('Invalid email/password');
    }
    await exitAccountDeactivationService.processForUser(user.id);
    await this.handleUserLogin({ res, user, updateLastLoginDate: true });
  }

  static readonly refreshToken = async (req: Request, res: Response) => {
    const refreshToken = req.cookies[REFRESH_TOKEN_COOKIE_NAME];
    const tokenFingerprint = req.cookies[TOKEN_FINGERPRINT_COOKIE_NAME];

    if (!refreshToken || !tokenFingerprint) {
      logger.error(`${req.requestId}: Missing refresh token or security fingerprint`);
      throw ApiError.unauthenticated('Authentication refresh failed');
    }

    const decodedToken = TokenUtil.decodeToken(refreshToken);

    if (!decodedToken || !('rid' in decodedToken)) {
      throw ApiError.unauthenticated('Invalid refresh token');
    }

    const { sub: userId, ctx, rid } = decodedToken;

    let userRecord = await userRepository.readById(userId);
    if (userRecord?.employeeId) {
      await exitAccountDeactivationService.processForUser(Number(userId));
      userRecord = await userRepository.readById(userId);
    }

    if (!userRecord) {
      throw ApiError.unauthenticated('Authentication failed');
    }
    if (decodedToken.ver !== userRecord.accessVersion) {
      throw ApiError.unauthenticated('Authentication refresh failed');
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, ...user } = userRecord;

    if (AuthUtil.hashUserContext(tokenFingerprint) !== ctx) {
      return res.sendStatus(401);
    }

    const storedRefreshToken = await RefreshTokenRepository.readById(rid);
    if (!storedRefreshToken) {
      throw ApiError.unauthenticated('Invalid refresh token');
    }
    if (storedRefreshToken.revokedAt || storedRefreshToken.expiresAt < new Date()) {
      logger.error(`${req.requestId}: SUSPICIOUS TOKEN ACTIVITY. User ID: ${userId}`);
      throw ApiError.unauthenticated('Invalid refresh token');
    }

    await RefreshTokenRepository.revoke(rid);

    await this.handleUserLogin({ res, user, updateLastLoginDate: false });
  };
}
