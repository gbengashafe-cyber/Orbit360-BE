import 'express';
import { ParsedQs } from 'qs';
import type { AuthenticatedUser } from '../features/authentication/authenticated-user';

declare module 'express-serve-static-core' {
  interface Request {
    requestId: string;
    requestIp?: string;
    requestPath?: string;
    user?: AuthenticatedUser;
    pagination: { page: number; rows: number };
    parsedQuery: ParsedQs;
    parsedSearchQuery: string | undefined;
    validatedBody: { [key: string]: any };
  }
}

declare module 'http' {
  interface IncomingMessage {
    requestId?: string;
    requestIp?: string;
    requestPath?: string;
  }
}
