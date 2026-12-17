import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import type { PasswordSetupService } from './password-setup.service';

const requestSchema = z.object({ email: z.email().max(100) });
const completeSchema = z.object({ token: z.string().length(64), password: z.string().min(1).max(128) });

export class PasswordSetupController {
  constructor(private readonly service: PasswordSetupService) {}

  readonly request = async (req: Request, res: Response) => {
    const { email } = requestSchema.parse(req.body);
    if (env.AUTH_METHOD === 'LOCAL') {
      await this.service.request(email);
    }
    return res.json(apiResponse({ data: {}, message: 'If the account is eligible, a password link will be sent.' }));
  };

  readonly complete = async (req: Request, res: Response) => {
    if (env.AUTH_METHOD !== 'LOCAL') {
      throw ApiError.badRequest('Local password setup is unavailable');
    }
    const input = completeSchema.parse(req.body);
    await this.service.complete(input);
    return res.json(apiResponse({ data: {}, message: 'Password set successfully. You can now sign in.' }));
  };
}
