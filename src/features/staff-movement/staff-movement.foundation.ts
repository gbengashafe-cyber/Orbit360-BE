/** Phase 1 domain definitions. These do not authorize or execute workflow decisions. */
export const MOVEMENT_CATEGORIES = [
  'INTERDEPARTMENTAL_TRANSFER',
  'INTERBRANCH_TRANSFER',
  'LOCATION_TRANSFER',
  'JOB_ROTATION',
  'REDEPLOYMENT',
  'SECONDMENT',
  'PROMOTION_RELATED',
  'INTRAGROUP_TRANSFER',
] as const;

export const MOVEMENT_STATES = [
  'DRAFT',
  'SUBMITTED',
  'PENDING_HR_VALIDATION',
  'PENDING_CURRENT_HOD',
  'PENDING_RECEIVING_HOD',
  'PENDING_FINAL_HR_REVIEW',
  'PENDING_FINAL_APPROVAL',
  'PENDING_ADDITIONAL_APPROVAL',
  'RETURNED',
  'CLARIFICATION',
  'APPROVED',
  'SCHEDULED',
  'COMPLETED',
  'REJECTED',
  'WITHDRAWN',
  'CANCELLED',
  'IMPLEMENTATION_FAILED',
  // Revision 2 supervisor-led transfer (path SUPERVISOR_TRANSFER).
  'PENDING_HR_OFFICER_AUTHORIZATION',
  'PENDING_HR_MANAGER_AUTHORIZATION',
  'PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE',
  // Revision 3.
  'AWAITING_RESUMPTION',
] as const;
export type MovementState = (typeof MOVEMENT_STATES)[number];

export const SUPERVISOR_TRANSFER = 'SUPERVISOR_TRANSFER';
export const TERMINAL_STATES: readonly MovementState[] = ['COMPLETED', 'REJECTED', 'WITHDRAWN', 'CANCELLED'];
export const STATUS_LABELS: Partial<Record<MovementState, string>> = {
  DRAFT: 'Draft',
  PENDING_HR_OFFICER_AUTHORIZATION: 'Awaiting HR Officer authorization',
  PENDING_HR_MANAGER_AUTHORIZATION: 'Awaiting HR Manager authorization',
  PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE: 'Awaiting receiving supervisor acceptance',
  AWAITING_RESUMPTION: 'Awaiting resumption',
  RETURNED: 'Returned for correction',
  CANCELLED: 'Cancelled',
  WITHDRAWN: 'Withdrawn',
  COMPLETED: 'Completed',
};

// This is only a structural guard: future services must also check actor, version and readiness.
const transitions: Record<MovementState, readonly MovementState[]> = {
  DRAFT: ['SUBMITTED', 'WITHDRAWN', 'PENDING_HR_OFFICER_AUTHORIZATION'],
  PENDING_HR_OFFICER_AUTHORIZATION: ['PENDING_HR_MANAGER_AUTHORIZATION', 'RETURNED', 'CANCELLED'],
  PENDING_HR_MANAGER_AUTHORIZATION: ['PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE', 'RETURNED', 'CANCELLED'],
  // Revision 3: acceptance, decline (D2), resumption and completion.
  PENDING_RECEIVING_SUPERVISOR_ACCEPTANCE: ['AWAITING_RESUMPTION', 'RETURNED', 'CANCELLED'],
  AWAITING_RESUMPTION: ['COMPLETED', 'CANCELLED'],
  SUBMITTED: ['PENDING_HR_VALIDATION'],
  PENDING_HR_VALIDATION: ['PENDING_CURRENT_HOD', 'RETURNED', 'REJECTED'],
  PENDING_CURRENT_HOD: ['PENDING_RECEIVING_HOD', 'RETURNED'],
  PENDING_RECEIVING_HOD: ['PENDING_FINAL_HR_REVIEW', 'RETURNED', 'REJECTED'],
  PENDING_FINAL_HR_REVIEW: ['PENDING_FINAL_APPROVAL', 'RETURNED'],
  PENDING_FINAL_APPROVAL: ['PENDING_ADDITIONAL_APPROVAL', 'APPROVED', 'RETURNED', 'CLARIFICATION', 'REJECTED'],
  PENDING_ADDITIONAL_APPROVAL: ['APPROVED', 'RETURNED', 'CLARIFICATION', 'REJECTED'],
  // Legacy resumption is handled by the RESUBMIT special case; revised requests resubmit to HR Officer authorization.
  RETURNED: ['PENDING_HR_OFFICER_AUTHORIZATION', 'CANCELLED'],
  CLARIFICATION: [],
  APPROVED: ['SCHEDULED', 'CANCELLED'],
  SCHEDULED: ['COMPLETED', 'IMPLEMENTATION_FAILED', 'CANCELLED'],
  IMPLEMENTATION_FAILED: ['SCHEDULED', 'COMPLETED'],
  COMPLETED: [],
  REJECTED: [],
  WITHDRAWN: [],
  CANCELLED: [],
};

export function isStructuralTransitionAllowed(from: MovementState, to: MovementState): boolean {
  return transitions[from]?.includes(to) ?? false;
}

export const REQUIRED_APPROVAL_STAGES = [
  'HR_PRELIMINARY',
  'CURRENT_HOD',
  'RECEIVING_HOD',
  'HR_RECOMMENDATION',
  'HEAD_OF_HR',
] as const;
export type RequiredApprovalStage = (typeof REQUIRED_APPROVAL_STAGES)[number];

/** Mandatory stages must occur exactly once and in order; optional stages follow the final authority. */
export function validateApprovalStages(stages: readonly string[]): boolean {
  const mandatory = stages.filter((stage) => (REQUIRED_APPROVAL_STAGES as readonly string[]).includes(stage));
  if (
    mandatory.length !== REQUIRED_APPROVAL_STAGES.length ||
    !mandatory.every((stage, index) => stage === REQUIRED_APPROVAL_STAGES[index])
  ) {
    return false;
  }
  const headIndex = stages.indexOf('HEAD_OF_HR');
  return (
    stages.every(
      (stage, index) =>
        (REQUIRED_APPROVAL_STAGES as readonly string[]).includes(stage) ||
        (index > headIndex && (stage === 'EXECUTIVE' || stage === 'FINANCIAL')),
    ) && new Set(stages).size === stages.length
  );
}

export const stageAuthority: Record<string, string> = {
  HR_PRELIMINARY: 'HR_OFFICER',
  CURRENT_HOD: 'CURRENT_HOD',
  RECEIVING_HOD: 'RECEIVING_HOD',
  HR_RECOMMENDATION: 'HR_OFFICER',
  HEAD_OF_HR: 'HEAD_OF_HR',
  EXECUTIVE: 'EXECUTIVE',
  FINANCIAL: 'FINANCIAL',
};
