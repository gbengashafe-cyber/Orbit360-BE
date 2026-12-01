import { z } from 'zod';
import { permissionSetOptions, profileTypeOptions, userStatusOptions } from './user.model';

export const userSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, 'First name must be at least 2 characters')
    .max(50, 'First name must be at most 50 characters'),
  lastName: z
    .string()
    .trim()
    .min(1, 'Last name must be at least 2 characters')
    .max(50, 'Last name must be at most 50 characters'),
  email: z.email().max(100, 'Only 100 characters are allowed for user email address'),
  profileImage: z.string().nullable().optional(),
  googleId: z.string().nullable().optional(),
  employeeId: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
  profileType: z.enum(profileTypeOptions),
  permissionSet: z.enum(permissionSetOptions).nullable().optional(),
});

export const createUserSchema = userSchema.extend({ password: z.string().optional() }).strict();
export const updateUserSchema = userSchema
  .partial()
  .extend({
    password: z.string().optional(),
    status: z.enum(userStatusOptions).optional(),
  })
  .strict()
  .refine((user) => Object.keys(user).length > 0, 'At least one user field must be provided');

export const userChangeRequestSchema = userSchema
  .omit({ googleId: true })
  .partial()
  .extend({ status: z.enum(userStatusOptions).optional() })
  .strict()
  .refine((user) => Object.keys(user).length > 0, 'At least one user field must be provided');

export const userChangeReviewCommentSchema = z.string().nullable().optional();

export const wrappedUserSchema = z.object({ user: z.unknown() }).strict();
export const userIdSchema = z.coerce.number().int().positive();
export const userListQuerySchema = z.object({
  page: z.number().int().positive(),
  rows: z.number().int().positive().max(250),
  filters: z
    .object({
      search: z.string().optional(),
    })
    .optional(),
});
