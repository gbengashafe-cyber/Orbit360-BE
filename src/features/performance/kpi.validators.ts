import { z } from 'zod';
import { KPI_STATUSES } from './kpi.model';

const directions = [
  'Higher is better',
  'Lower is better',
  'Target range',
  'Percentage completion',
  'Milestone achievement',
  'Binary achievement',
  'Qualitative rating',
  'Approved custom formula',
];
const formulas = ['Actual ÷ target × 100', 'Improvement from baseline (%)'];
const options = {
  category: ['People', 'Financial', 'Commercial', 'Operational', 'Technology', 'Control', 'Customer experience'],
  direction: directions,
  frequency: ['Monthly', 'Quarterly', 'Half-yearly', 'Annual', 'Per milestone'],
  aggregation: ['Sum', 'Average', 'Weighted average', 'Latest value', 'Cumulative value', 'Milestone completion'],
  source: ['Manual entry', 'Existing Orbit360 module', 'Authorised external integration', 'Approved import'],
  evidence: ['Yes', 'No'],
  overachievement: ['Yes', 'No'],
  customTarget: ['Yes', 'No'],
  acknowledgement: ['Yes', 'No'],
  policy: ['Target attainment', 'Minimum threshold gate'],
  missing: ['Await data', 'Score zero'],
  zero: ['Score as actual', 'Treat as missing'],
  approval: ['Independent reviewer approval'],
};

const optionalString = z.string().trim().max(2000).nullable().optional();
// z.coerce is the project's established boundary coercion for JSON form payloads.
/* eslint-disable sonarjs/deprecation */
const optionalEmployee = z.preprocess(
  (value) => (value === '' || value === undefined ? null : value),
  z.coerce.number().int().positive().nullable().optional(),
);
const payload = z
  .object({
    code: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(255),
    description: optionalString,
    purpose: optionalString,
    category: z.string().trim().max(100).nullable().optional(),
    unit: z.string().trim().max(100).nullable().optional(),
    direction: z
      .enum(directions as [string, ...string[]])
      .nullable()
      .optional(),
    frequency: z.string().trim().max(64).nullable().optional(),
    baseline: z.coerce.number().finite().nullable().optional(),
    threshold: z.coerce.number().finite().nullable().optional(),
    target: z.coerce.number().finite().nullable().optional(),
    rangeMax: z.coerce.number().finite().nullable().optional(),
    stretch: z.coerce.number().finite().nullable().optional(),
    defaultWeight: z.coerce.number().finite().min(0).max(100).nullable().optional(),
    minScore: z.coerce.number().finite().min(0).max(100).default(0),
    maxScore: z.coerce.number().finite().min(0).max(100).default(100),
    precision: z.coerce.number().int().min(0).max(4).default(1),
    formula: z.string().trim().max(100).nullable().optional(),
    aggregation: z.string().trim().max(64).nullable().optional(),
    source: z.string().trim().max(100).nullable().optional(),
    sourceModule: z.string().trim().max(100).nullable().optional(),
    owner: optionalEmployee,
    dataOwner: optionalEmployee,
    validator: optionalEmployee,
    objectiveId: z.string().trim().max(191).nullable().optional(),
    evidence: z.string().trim().max(8).nullable().optional(),
    evidenceTypes: z.array(z.string().trim().max(64)).nullable().optional(),
    instructions: optionalString,
    policy: z.string().trim().max(100).nullable().optional(),
    missing: z.string().trim().max(64).nullable().optional(),
    zero: z.string().trim().max(64).nullable().optional(),
    overachievement: z.string().trim().max(8).nullable().optional(),
    customTarget: z.string().trim().max(8).nullable().optional(),
    acknowledgement: z.string().trim().max(8).nullable().optional(),
    approval: z.string().trim().max(100).nullable().optional(),
    departments: z.array(z.string().trim().min(1).max(100)).default([]),
    roles: z.array(z.string().trim().min(1).max(100)).default([]),
    grades: z.array(z.string().trim().min(1).max(32)).default([]),
    effectiveDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  })
  .superRefine((value, ctx) => {
    for (const [key, allowed] of Object.entries(options))
      if (value[key as keyof typeof value] != null && !allowed.includes(value[key as keyof typeof value] as string))
        ctx.addIssue({ code: 'custom', path: [key], message: 'Choose a supported option.' });
    if (value.direction === 'Approved custom formula' && !formulas.includes(value.formula || ''))
      ctx.addIssue({ code: 'custom', path: ['formula'], message: 'Choose an approved formula.' });
    if (value.direction === 'Target range' && value.rangeMax != null && value.target != null && value.rangeMax <= value.target)
      ctx.addIssue({ code: 'custom', path: ['rangeMax'], message: 'Upper boundary must exceed the target.' });
    if (value.direction === 'Higher is better' && value.target != null && value.target <= 0)
      ctx.addIssue({ code: 'custom', path: ['target'], message: 'Target must be positive.' });
    if (value.direction === 'Lower is better' && value.target != null && value.target <= 0)
      ctx.addIssue({ code: 'custom', path: ['target'], message: 'Target must be positive.' });
    if (value.direction === 'Binary achievement' && value.target != null && ![0, 1].includes(value.target))
      ctx.addIssue({ code: 'custom', path: ['target'], message: 'Binary target must be 0 or 1.' });
  });
/* eslint-enable sonarjs/deprecation */

export const validateKpiPayload = (value: unknown) => payload.parse(value);
export const validateExpectedVersion = z.object({ expectedRecordVersion: z.coerce.number().int().positive() });
export const validateReturn = validateExpectedVersion.extend({ comment: z.string().trim().min(1).max(2000) });
export const validateKpiId = z.object({ id: z.coerce.number().int().positive(), versionId: z.coerce.number().int().positive() });
export const isKpiStatus = (value: string): value is (typeof KPI_STATUSES)[number] => KPI_STATUSES.includes(value as any);
