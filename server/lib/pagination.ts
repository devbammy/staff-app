/**
 * Opt-in pagination for list endpoints: when the client sends `page` or
 * `limit`, results are paginated and a `meta` object is added next to the
 * existing response keys, so current clients that don't paginate keep working.
 */
export interface Pagination {
  page: number;
  limit: number;
  skip: number;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

const toInt = (value: unknown, fallback: number): number => {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** Always returns a pagination (used by endpoints that are paginated by default). */
export const parsePagination = (
  query: Record<string, unknown>,
  { defaultLimit = 25, maxLimit = 100 } = {},
): Pagination => {
  const page = toInt(query.page, 1);
  const limit = Math.min(toInt(query.limit, defaultLimit), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
};

/** Returns a pagination only if the client asked for one. */
export const optionalPagination = (
  query: Record<string, unknown>,
  options?: { defaultLimit?: number; maxLimit?: number },
): Pagination | null =>
  query.page !== undefined || query.limit !== undefined
    ? parsePagination(query, options)
    : null;

export const pageMeta = (total: number, { page, limit }: Pagination): PageMeta => ({
  page,
  limit,
  total,
  pages: Math.max(1, Math.ceil(total / limit)),
});

/** Allow-listed sort, e.g. `?sort=-createdAt` or `?sort=name`. */
export const parseSort = (
  value: unknown,
  allowed: readonly string[],
  fallback: Record<string, 1 | -1>,
): Record<string, 1 | -1> => {
  if (typeof value !== 'string' || !value) return fallback;
  const desc = value.startsWith('-');
  const field = desc ? value.slice(1) : value;
  return allowed.includes(field) ? { [field]: desc ? -1 : 1 } : fallback;
};
