import { z } from 'zod';

export const magicLinkLoginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Ingresa tu correo electrónico.')
    .email('Ingresa un correo electrónico válido.'),
  next: z.string().optional(),
});

export type MagicLinkLoginInput = z.infer<typeof magicLinkLoginSchema>;

export const authCallbackParamsSchema = z.object({
  code: z.string().min(1).optional(),
  token_hash: z.string().min(1).optional(),
  type: z.enum(['magiclink', 'email', 'signup', 'recovery', 'invite']).optional(),
  next: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export type AuthCallbackParams = z.infer<typeof authCallbackParamsSchema>;

export interface MagicLinkActionState {
  readonly status: 'idle' | 'sent' | 'error';
  readonly message?: string;
  readonly email?: string;
}

export const INITIAL_MAGIC_LINK_STATE: MagicLinkActionState = {
  status: 'idle',
};
