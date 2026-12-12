import qs from 'qs';
import z from 'zod';

const DEFAULT_PAGE = 1;
const DEFAULT_ROWS_COUNT = 25;
const MAX_ROWS_COUNT = 250;
const MAX_PAGE = 10_000;

export interface Pagination {
  page: number;
  rows: number;
  offset: number;
}

const toPositiveInt = (value: unknown): number | undefined => {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : undefined;
  }

  if (typeof value === 'string' && /^\d{1,15}$/.test(value.trim())) {
    const n = Number(value);
    return n > 0 ? n : undefined;
  }
  return undefined;
};

export const parsePageAndLimitNumber = (pageNo?: unknown, limit?: unknown): Pagination => {
  const page = Math.min(toPositiveInt(pageNo) ?? DEFAULT_PAGE, MAX_PAGE);
  const rows = Math.min(toPositiveInt(limit) ?? DEFAULT_ROWS_COUNT, MAX_ROWS_COUNT);

  return { page, rows, offset: (page - 1) * rows };
};

const MAX_SEARCH_LENGTH = 100;
const searchQuerySchema = z
  .string()
  .trim()
  .max(MAX_SEARCH_LENGTH)
  .optional()
  .transform((value) => value || undefined);

export const parseSearchQuery = (search: unknown): string | undefined => {
  const result = searchQuerySchema.safeParse(search);
  return result.success ? result.data : undefined;
};

const parseQueryParams = (query) => {
  return qs.parse(query, { parameterLimit: 10 });
};

export { parseQueryParams };
