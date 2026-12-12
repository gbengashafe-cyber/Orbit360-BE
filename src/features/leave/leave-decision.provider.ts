import { db } from '../../db';
import { Employee } from '../employee/employee.model';
import { Leave } from './leave.model';
import { LeaveDecisionService } from './leave-decision.service';

export const leaveDecisionService = new LeaveDecisionService(db, Leave, Employee);
