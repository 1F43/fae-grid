/** Defines headers for request retry after. */

/** Adapters may throw a Response, an error with response.headers, or retryAfterMs. */
export function requestRetryAfterMs(error: unknown, now = Date.now()): number {
  if (!error || typeof error !== 'object') return 0;
  const value = error as { retryAfterMs?: number; retryAfter?: string | number;
    headers?: Headers | Record<string, string>; response?: { headers?: Headers | Record<string, string> } };
  if (Number.isFinite(value.retryAfterMs) && value.retryAfterMs! >= 0) return value.retryAfterMs!;
  const headers = value.headers ?? value.response?.headers;
  // HTTP header names are case-insensitive, including in plain-record adapters.
  const header = headers && ('get' in headers && typeof headers.get === 'function'
    ? headers.get('Retry-After')
    : Object.entries(headers as Record<string, string>).find(([name]) => name.toLowerCase() === 'retry-after')?.[1]);
  const retryAfter = value.retryAfter ?? header;
  if (retryAfter == null) return 0;
  const text = String(retryAfter).trim();
  // HTTP dates are always GMT; the asctime form carries no zone and would otherwise parse as local time.
  const httpDate = /^[A-Za-z]{3} [A-Za-z]{3} [ \d]\d \d{2}:\d{2}:\d{2} \d{4}$/.test(text) ? `${text} GMT` : text;
  const milliseconds = /^\d+(\.\d+)?$/.test(text) ? Number(text) * 1000 : Date.parse(httpDate) - now;
  return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
}
