import type { APIRoute } from 'astro';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../../db/client';
import { comparePassword, signToken, setAuthCookie } from '../../../lib/auth';
import { DEFAULT_ACADEMIA_ID } from '../../../lib/tenant';
import {
  RATE_LIMITS, chaveLoginConta, chaveLoginIp, normalizarIp, rateLimiter, respostaRateLimit,
} from '../../../lib/rate-limit';

const LoginSchema = z.object({
  email: z.string().email('E-mail inválido'),
  senha: z.string().min(1, 'Senha obrigatória'),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Corpo inválido' }, { status: 400 });
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: 'E-mail ou senha inválidos' }, { status: 400 });
  }

  const { email, senha } = parsed.data;

  // Rate limit (QA 18/12): por IP+e-mail e por IP, antes de ir ao banco
  // e de rodar o bcrypt. Mensagem genérica, sem vazar se o e-mail existe.
  const ip = normalizarIp(clientAddress);
  const chaveConta = chaveLoginConta(ip, email);
  const limite = rateLimiter.consumeAll([
    { key: chaveConta, ...RATE_LIMITS.loginConta },
    { key: chaveLoginIp(ip), ...RATE_LIMITS.loginIp },
  ]);
  if (!limite.allowed) return respostaRateLimit(limite.retryAfterSeconds);

  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, email.toLowerCase().trim()))
    .limit(1);

  if (!user || !user.senhaHash) {
    return Response.json({ error: 'Credenciais inválidas' }, { status: 401 });
  }

  const ok = await comparePassword(senha, user.senhaHash);
  if (!ok) {
    return Response.json({ error: 'Credenciais inválidas' }, { status: 401 });
  }

  // Sucesso limpa o contador da conta (erros anteriores não punem quem
  // finalmente acertou); o contador por IP permanece.
  rateLimiter.clear(chaveConta);

  const academiaId = user.academiaId ?? DEFAULT_ACADEMIA_ID;
  const token = signToken({ id: user.id, email: user.email, nome: user.nome, role: user.role, academiaId });
  setAuthCookie(cookies, token);

  return Response.json({
    user: { id: user.id, email: user.email, nome: user.nome, role: user.role, academiaId },
  });
};
