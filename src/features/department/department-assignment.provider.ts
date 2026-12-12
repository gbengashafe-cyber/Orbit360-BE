import { Department } from './department.model';
import { DepartmentAssignmentService } from './department-assignment.service';
export const departmentAssignmentService = new DepartmentAssignmentService(Department);
