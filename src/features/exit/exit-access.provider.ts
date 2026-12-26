import { assertEmployeeInHrScope } from '../../dashboard/hr-dashboard/hr-workflow-scope';
import { ExitAccessService } from './exit-access.service';

export const exitAccessService = new ExitAccessService(assertEmployeeInHrScope);
