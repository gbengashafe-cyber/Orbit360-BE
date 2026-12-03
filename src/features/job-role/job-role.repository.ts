import { JobRolePermissions } from '../permissions/permission.model';
import { JobRole } from './job-role.model';

class JobRoleRepository {
  static readonly getJobRolePermissions = async (jobRoleId: number) => {
    const results = await JobRolePermissions.findAll({
      where: { jobRoleId },
      attributes: ['permission'],
      raw: true,
    });
    const permissions = results.flatMap((result) => result.permission);
    return permissions;
  };

  static readonly readById = async (id) => {
    return JobRole.findByPk(id, {
      include: [
        { association: 'jobRoleDepartment', attributes: ['id', 'name'] },
        {
          model: JobRolePermissions,
          as: 'permissions',
          include: [{ association: 'permissionDetails', attributes: ['code', 'description'] }],
        },
      ],
    });
  };
}

export { JobRoleRepository };
