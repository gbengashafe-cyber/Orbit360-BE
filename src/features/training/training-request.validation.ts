import z from 'zod';
import { DELIVERY_METHOD, REQUEST_SCOPE, TRAINING_PRIORITY, TRAINING_TYPES } from './training-request.model';

export const trainingRequestSchema = z
  .object({
    trainingType: z.enum(TRAINING_TYPES, `Unknown training type. Allowed training types are ${TRAINING_TYPES.join(', ')}.`),
    priority: z.enum(TRAINING_PRIORITY, `Unknown training priority. Allowed priorities are ${TRAINING_PRIORITY.join(',')} `),
    requestScope: z.enum(REQUEST_SCOPE, `Allowed request scopes are ${REQUEST_SCOPE.join(', ')}`),
    trainingTitle: z.string('Invalid training title').min(1, 'Training title is required'),
    trainingDescription: z.string('Invalid training description').min(1, 'Training description is required'),
    businessJustification: z.string('Invalid business justification'),
    skillsToGain: z.string('The skill to gain is required'),
    deliveryMethod: z.enum(DELIVERY_METHOD, `Unknown training priority. Allowed priorities are ${DELIVERY_METHOD.join(',')} `),
    preferredTimeframe: z.string('Preferred timeframe is required'),
    estimatedDuration: z.string('Invalid estimated time'),
    estimatedCost: z.coerce.number('Invalid estimated cost').positive('Invalid estimated cost'),
    trainingProvider: z.string('Invalid training provider'),
    numberOfTeamMembers: z.coerce.number('Invalid number of team members').optional(),
  })
  .refine(
    (val) => {
      return !(val.requestScope?.toUpperCase() === 'TEAM' && !val.numberOfTeamMembers);
    },
    {
      message: 'The number of team members must be specifies',
      path: ['numberOfTeamMembers'],
    },
  );
