import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

const name = (label: string) =>
  z
    .string({ message: `${label} name is required` })
    .trim()
    .min(1, `${label} name is required`)
    .max(255, `${label} name must be 255 characters or fewer`);
const documentType = z.enum(['contract', 'policy', 'memo', 'performance_review', 'other'], { message: 'Invalid document type' });
const accessLevel = z.enum(['private', 'public'], { message: 'Invalid access level' });
// Multipart forms send an empty string for "no folder".
const folderReference = z.preprocess((value) => (value === '' ? null : value), z.uuid('Invalid folder').nullable());

const createDocumentSchema = z.object({
  name: name('Document'),
  document_type: documentType.default('other'),
  access_level: accessLevel.default('private'),
  folder_id: folderReference.optional(),
  file_url: z
    .url({ protocol: /^https?$/, message: 'Invalid document URL' })
    .max(500)
    .optional(),
});

// Storage keys, ownership and identifiers are never client-editable.
const updateDocumentSchema = z
  .object({
    name: name('Document').optional(),
    document_type: documentType.optional(),
    access_level: accessLevel.optional(),
    folder_id: folderReference.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'No supported changes were provided' });

const createFolderSchema = z.object({ name: name('Folder'), parent_folder_id: folderReference.optional() });

const updateFolderSchema = z
  .object({ name: name('Folder').optional(), parent_folder_id: folderReference.optional() })
  .refine((value) => Object.keys(value).length > 0, { message: 'No supported changes were provided' });

const validateBody = (schema: z.ZodType) => (req: Request, _res: Response, next: NextFunction) => {
  req.body = schema.parse(req.body ?? {});
  next();
};

export const validateCreateDocument = validateBody(createDocumentSchema);
export const validateUpdateDocument = validateBody(updateDocumentSchema);
export const validateCreateFolder = validateBody(createFolderSchema);
export const validateUpdateFolder = validateBody(updateFolderSchema);
