export const PERMISSION_CATALOG = {
  VIEW_HR_ANALYTICS: 'View HR analytics',
  MANAGE_STAFF_MOVEMENT_CONFIGURATION: 'Manage staff movement configuration',
  SUPERVISE_EMPLOYEES: 'Supervise employees',
  REVIEW_STAFF_MOVEMENT: 'Review staff movement',
  APPROVE_STAFF_MOVEMENT: 'Approve staff movement',
  APPROVE_COMPLAINTS: 'Approve complaints',
  MANAGE_COMPLAINTS: 'Manage complaints',
  APPROVE_JOB_POSTINGS: 'Approve job postings',
  APPROVE_DOCUMENT_DELETION: 'Approve HR document and folder deletion requests',
  APPROVE_EMPLOYEES: 'Approve employee changes',
  APPROVE_PAYROLL_OVERRIDE: 'Approve payroll overrides',
  APPROVE_PAYROLLS: 'Approve payrolls',
  APPROVE_EXITS: 'Approve employee exits',
  APPROVE_RECRUITMENTS: 'Approve recruitment actions',
  APPROVE_TRAINING_REQUESTS: 'Approve training requests',
  APPROVE_LOANS: 'Approve loan requests',
  LIST_LOANS: 'View loan records',
  LIST_PAYROLLS: 'View payroll records',
  LIST_EMPLOYEES: 'View employee records',
  LIST_EMPLOYEE_DIRECTORY: 'View the basic employee directory',
  VIEW_AUDIT_LOGS: 'View audit event metadata',
  AUDIT_LIST_LEAVES: 'View restricted leave request data for audit',
  LIST_TRAINING_REQUESTS: 'View training requests',
  MANAGE_RECRUITMENT: 'Manage recruitment',
  MANAGE_LOANS: 'Manage loans',
  MANAGE_ONBOARDING: 'Manage onboarding',
  MANAGE_PAYROLLS: 'Manage payroll',
  MANAGE_EXITS: 'Manage employee exits',
  MANAGE_USERS: 'Manage user accounts',
  MANAGE_DOCUMENTS: 'Manage HR documents',
  MANAGE_EMPLOYEES: 'Manage employee records',
  MANAGE_JOB_POSTINGS: 'Manage job postings',
  MANAGE_TRAINING_REQUESTS: 'Manage training requests',
} as const satisfies Record<string, string>;

export type Permission = keyof typeof PERMISSION_CATALOG;

export const getElevatedPermissions = (profileType: string, permissionSet: string | null): Permission[] => {
  if (profileType === 'ADMIN' && permissionSet === 'AUDIT') {
    return ['LIST_EMPLOYEE_DIRECTORY', 'VIEW_AUDIT_LOGS', 'AUDIT_LIST_LEAVES'];
  }
  return [];
};
