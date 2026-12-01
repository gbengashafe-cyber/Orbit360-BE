import { createHash } from 'node:crypto';
import type { InferAttributes } from 'sequelize';
import type { UserChangeRequest } from './user-change-request.model';
import type { User } from './user.model';

type UserState = Pick<
  InferAttributes<UserChangeRequest>,
  'firstName' | 'lastName' | 'email' | 'profileImage' | 'employeeId' | 'profileType' | 'permissionSet' | 'status'
>;

export class UserUtil {
  static readonly getUserState = (user: User): UserState => ({
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    profileImage: user.profileImage,
    employeeId: user.employeeId,
    profileType: user.profileType,
    permissionSet: user.permissionSet,
    status: user.status,
  });

  static readonly hashUserState = (state: UserState): string =>
    createHash('sha256')
      .update(
        JSON.stringify([
          state.firstName,
          state.lastName,
          state.email,
          state.profileImage,
          state.employeeId,
          state.profileType,
          state.permissionSet,
          state.status,
        ]),
      )
      .digest('hex');
}
