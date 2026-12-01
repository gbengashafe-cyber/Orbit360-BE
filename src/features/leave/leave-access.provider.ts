import { Employee } from '../employee/employee.model';
import { LeaveAccessService } from './leave-access.service';

export const leaveAccessService = new LeaveAccessService(Employee);
