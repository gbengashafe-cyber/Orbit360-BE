import { db } from '../../db';
import { Employee } from '../employee/employee.model';
import { Leave } from './leave.model';
import { LeaveDecisionService } from './leave-decision.service';
import { LeaveBalanceService } from './leave-balance.service';

export const leaveDecisionService = new LeaveDecisionService(db, Leave, Employee, LeaveBalanceService);
