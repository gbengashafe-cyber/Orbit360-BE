import { InferAttributes, InferCreationAttributes, Op } from 'sequelize';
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

  static readonly create = (position: InferCreationAttributes<JobRole>) => {
    return JobRole.create(position);
  };

  static readonly read = async ({ page, rows, query }) => {
    const whereCondition = query ? { title: { [Op.substring]: query } } : {};

    return JobRole.findAndCountAll({ where: whereCondition, limit: rows, offset: (page - 1) * rows });
  };

  static readonly readById = async (id) => {
    return JobRole.findByPk(id, {
      include: [
        {
          model: JobRolePermissions,
          as: 'permissions',
          include: [{ association: 'permissionDetails', attributes: ['code', 'description'] }],
        },
      ],
    });
  };

  static readonly update = async (id, role: InferAttributes<JobRole>) => {
    return JobRole.update(role, { where: { id } });
  };
}

export { JobRoleRepository };
