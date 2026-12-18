import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  DATABASE_URL: z.string().optional().transform((v) => v || undefined),
  JWT_SECRET: z.string().optional().transform((v) => v || undefined),
  CORS_ORIGINS: z.string().default('*'),
});

const parsed = schema.parse(process.env);

if (parsed.NODE_ENV === 'production' && (!parsed.JWT_SECRET || parsed.JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET é obrigatório em produção e precisa ter pelo menos 32 caracteres.');
}

export const env = {
  ...parsed,
  JWT_SECRET: parsed.JWT_SECRET ?? 'segredo-de-desenvolvimento-nao-use-em-producao',
  corsOrigins: parsed.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
};
