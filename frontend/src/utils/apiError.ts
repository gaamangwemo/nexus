import axios from 'axios';

/** Server-provided error message from an axios error, or a fallback. */
export const apiErrorMessage = (err: unknown, fallback: string): string => {
  if (axios.isAxiosError(err)) {
    const message = (err.response?.data as { message?: unknown } | undefined)?.message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
};

/** Any extra field the server returned alongside an error (e.g. voucher details). */
export const apiErrorField = <T>(err: unknown, field: string): T | undefined => {
  if (!axios.isAxiosError(err)) return undefined;
  return (err.response?.data as Record<string, unknown> | undefined)?.[field] as T | undefined;
};
