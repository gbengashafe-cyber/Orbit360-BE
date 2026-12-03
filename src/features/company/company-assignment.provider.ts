import { Company } from './company.model';
import { CompanyAssignmentService } from './company-assignment.service';
export const companyAssignmentService = new CompanyAssignmentService(Company);
