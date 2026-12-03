import { ApiError } from './api-error';

export class ApprovalUtil {
  static readonly requireRejectionNote = (comment: string | null | undefined): string => {
    const note = comment?.trim();
    if (!note) throw ApiError.badRequest('A note is required when rejecting a request');
    return note;
  };
}
