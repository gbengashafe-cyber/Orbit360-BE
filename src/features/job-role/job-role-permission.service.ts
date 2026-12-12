import type { ModelStatic } from 'sequelize';
import type { Permission } from '../permissions/permission.model';

export class JobRolePermissionService {
  constructor(private readonly permissions: ModelStatic<Permission>) {}

  readonly list = () => this.permissions.findAll({ attributes: ['code', 'description'], order: [['code', 'ASC']] });
}
