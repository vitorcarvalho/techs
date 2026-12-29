import { z } from 'zod';

/** Códigos estáveis. O texto mostrado ao utilizador vem do i18n do cliente, não do `message`. */
export const ErrorCode = z.enum([
  'bad_request',
  'validation_failed',
  'unauthenticated',
  'invalid_credentials',
  'forbidden',
  'origin_mismatch',
  'not_found',
  'email_taken',
  'handle_taken',
  'slug_taken',
  'last_owner',
  'transfer_pending',
  'transfer_exists',
  'transfer_to_self',
  'transfer_expired',
  'publish_requirements_missing',
  'not_failed',
  'too_large',
  'internal',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ApiErrorBody = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;
