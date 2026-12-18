import type { APIRoute } from 'astro';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../db/client';
import { comparePassword, signToken, setAuthCookie } from '../../../lib/auth';
import {
  RATE_LIMITS, chaveLoginConta, chaveLoginIp, normalizarIp, rateLimiter, respostaRateLimit,
} from '../../../lib/rate-limit';

const LoginSchema = z.object({
  email: z.string().email('E-mail inválido'),
  senha: z.string().min(1, 'Senha obrigatória'),
  // Identificador (slug) da academia — só necessário quando o mesmo
  // e-mail+senha existe em mais de uma academia (e-mail é único POR
  // academia). QA médios 18/12/2026.
  academiaSlug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{0,99}$/)
    .optional(),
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

  const { email, senha, academiaSlug } = parsed.data;
  const emailNorm = email.toLowerCase().trim();

  // Rate limit (QA 18/12): por IP+e-mail e por IP, antes de ir ao banco
  // e de rodar o bcrypt. Mensagem genérica, sem vazar se o e-mail existe.
  const ip = normalizarIp(clientAddress);
  const chaveConta = chaveLoginConta(ip, emailNorm);
  const limite = rateLimiter.consumeAll([
    { key: chaveConta, ...RATE_LIMITS.loginConta },
    { key: chaveLoginIp(ip), ...RATE_LIMITS.loginIp },
  ]);
  if (!limite.allowed) return respostaRateLimit(limite.retryAfterSeconds);

  // E-mail é único POR academia: pode existir um usuário por tenant com
  // o mesmo e-mail. Busca todos (filtrando pelo slug quando informado) e
  // só autentica quando exatamente um casa com a senha.
  const candidatos = await db
    .select({
      id: schema.users.id,
      email: schema.users.email,
      nome: schema.users.nome,
      role: schema.users.role,
      academiaId: schema.users.academiaId,
      senhaHash: schema.users.senhaHash,
      ativo: schema.users.ativo,
      academiaAtiva: schema.academias.ativa,
    })
    .from(schema.users)
    .innerJoin(schema.academias, eq(schema.academias.id, schema.users.academiaId))
    .where(
      academiaSlug
        ? and(eq(schema.users.email, emailNorm), eq(schema.academias.slug, academiaSlug))
        : eq(schema.users.email, emailNorm),
    );

  const elegiveis = candidatos.filter((u) => u.ativo && u.academiaAtiva && u.senhaHash);
  const casamentos = [];
  for (const candidato of elegiveis) {
    if (await comparePassword(senha, candidato.senhaHash as string)) {
      casamentos.push(candidato);
    }
  }

  if (casamentos.length === 0) {
    return Response.json({ error: 'Credenciais inválidas' }, { status: 401 });
  }

  if (casamentos.length > 1) {
    // Mesmo e-mail+senha em academias diferentes: não escolhe tenant no
    // escuro. O formulário exibe o campo da academia e reenvia com slug.
    return Response.json(
      {
        error: 'Este e-mail existe em mais de uma academia. Informe o identificador da sua academia para entrar.',
        code: 'ACADEMIA_NECESSARIA',
        precisaAcademia: true,
      },
      { status: 409 },
    );
  }

  const user = casamentos[0];

  // Sucesso limpa o contador da conta (erros anteriores não punem quem
  // finalmente acertou); o contador por IP permanece.
  rateLimiter.clear(chaveConta);

  const token = signToken({
    id: user.id, email: user.email, nome: user.nome, role: user.role, academiaId: user.academiaId,
  });
  setAuthCookie(cookies, token);

  return Response.json({
    user: { id: user.id, email: user.email, nome: user.nome, role: user.role, academiaId: user.academiaId },
  });
};
