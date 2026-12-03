import { Company } from './company.model';
import { Department } from '../department/department.model';

class CompanyRepository {
  static readonly read = ({ page, rows, includeInactive = false }) => {
    return Company.findAndCountAll({
      where: includeInactive ? undefined : { isActive: true },
      limit: rows,
      offset: (page - 1) * rows,
    });
  };

  static readonly readById = async (id) => {
    return Company.findByPk(id);
  };

  static readonly readDepartments = async (companyId: number) => {
    return Company.findByPk(companyId, {
      include: [
        {
          model: Department,
          as: 'departments',
          required: false,
          where: { isActive: true },
          attributes: { exclude: ['createdAt', 'updatedAt'] },
        },
      ],
    });
  };
}

export { CompanyRepository };
