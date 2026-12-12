import config from 'config';
import { db } from '../../db';
import { MailUtil } from '../../utils/mail.util';
import { User } from '../users/user.model';
import { AuthUtil } from './auth.utils';
import { PasswordSetupToken } from './password-setup-token.model';
import { PasswordSetupService } from './password-setup.service';
import { PasswordSetupController } from './password-setup.controller';

export const passwordSetupService = new PasswordSetupService(
  db,
  User,
  PasswordSetupToken,
  AuthUtil.hashPassword,
  AuthUtil.validate,
  MailUtil.sendMail,
  config.get<string>('mail.frontendURL'),
);
export const passwordSetupController = new PasswordSetupController(passwordSetupService);
