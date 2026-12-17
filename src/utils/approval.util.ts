import { ApiError } from './api-error';
import { z } from 'zod';

export class ApprovalUtil {
  static readonly parseComment = (input: unknown, decision: 'APPROVED' | 'REJECTED'): string | null => {
    const result = z.object({ comment: z.string().nullable().optional() }).strict().safeParse(input);
    if (!result.success) {
      throw ApiError.badRequest('Invalid decision comment');
    }
    const comment = result.data.comment;
    return decision === 'REJECTED' ? ApprovalUtil.requireRejectionNote(comment) : comment?.trim() || null;
  };

  static readonly requireRejectionNote = (comment: string | null | undefined): string => {
    const note = typeof comment === 'string' ? comment.trim() : '';
    if (!note) {
      throw ApiError.badRequest('A note is required when rejecting a request');
    }
    return note;
  };
}
