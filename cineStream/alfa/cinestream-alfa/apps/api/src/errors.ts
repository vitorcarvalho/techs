import type { ApiErrorBody, ErrorCode } from '@cs/contracts';
import type { ZodError } from 'zod';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message?: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message ?? code);
  }

  body(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, ...(this.fields ? { fields: this.fields } : {}) } };
  }
}

export const notFound = (what = 'Recurso') => new ApiError(404, 'not_found', `${what} não encontrado`);
export const forbidden = (message = 'Sem permissão') => new ApiError(403, 'forbidden', message);

export function fromZod(err: ZodError, prefix = ''): ApiError {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = [prefix, ...issue.path.map(String)].filter(Boolean).join('.') || '_';
    fields[key] ??= issue.message;
  }
  return new ApiError(400, 'validation_failed', 'Dados inválidos', fields);
}
