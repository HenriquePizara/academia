import type { APIRoute } from 'astro';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../db/client';
import { hashPassword, signToken, setAuthCookie } from '../../../lib/auth';
import { normalizarTelefone, telefoneValido } from '../../../lib/telefone';
import { ensureAcademiaPadrao } from '../../../lib/tenant';
import {
  RATE_LIMITS, chaveRegistro, normalizarIp, rateLimiter, respostaRateLimit,
} from '../../../lib/rate-limit';

const RegisterSchema = z.object({
  nome: z.string().min(2, 'Nome deve ter pelo menos 2 caracteres').max(255),
  email: z.string().email('E-mail inválido'),
  senha: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres').max(128),
  role: z.enum(['aluno', 'personal']).optional().default('aluno'),
  telefone: z.string().max(32).optional(),
  // LGPD: o telefone só é guardado com consentimento explícito.
  consentimentoTelefone: z.boolean().optional().default(false),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  // Rate limit (QA 18/12): conta toda tentativa, válida ou não, antes de
  // qualquer escrita no banco.
  const limite = rateLimiter.consume(
    chaveRegistro(normalizarIp(clientAddress)),
    RATE_LIMITS.registro.limit,
    RATE_LIMITS.registro.windowMs,
  );
  if (!limite.allowed) return respostaRateLimit(limite.retryAfterSeconds);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Corpo inválido' }, { status: 400 });
  }

  const parsed = RegisterSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.errors[0]?.message ?? 'Dados inválidos' },
      { status: 400 },
    );
  }

  const { nome, email, senha, role, telefone, consentimentoTelefone } = parsed.data;
  const emailNorm = email.toLowerCase().trim();

  const telefoneNorm = telefone?.trim() || null;
  if (telefoneNorm && !consentimentoTelefone) {
    return Response.json(
      { error: 'Para informar o telefone é preciso autorizar o contato via WhatsApp' },
      { status: 400 },
    );
  }
  if (telefoneNorm && !telefoneValido(telefoneNorm)) {
    return Response.json(
      { error: 'Telefone inválido — use DDD + número, ex.: (11) 97672-9229' },
      { status: 400 },
    );
  }

  const academiaId = await ensureAcademiaPadrao();

  const [existing] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.email, emailNorm), eq(schema.users.academiaId, academiaId)))
    .limit(1);

  if (existing) {
    return Response.json({ error: 'E-mail já cadastrado' }, { status: 409 });
  }

  const senhaHash = await hashPassword(senha);

  const [user] = await db
    .insert(schema.users)
    .values({
      nome: nome.trim(),
      email: emailNorm,
      senhaHash,
      role,
      provider: 'email',
      telefone: normalizarTelefone(telefoneNorm),
      academiaId,
    })
    .returning();

  // Registra o consentimento LGPD do telefone, quando dado.
  if (telefoneNorm && consentimentoTelefone) {
    await db
      .insert(schema.consentimentos)
      .values({
        academiaId,
        userId: user.id,
        tipo: 'telefone_whatsapp',
        versao: 'v1',
      })
      .onConflictDoNothing();
  }

  const token = signToken({ id: user.id, email: user.email, nome: user.nome, role: user.role, academiaId });
  setAuthCookie(cookies, token);

  return Response.json(
    { user: { id: user.id, email: user.email, nome: user.nome, role: user.role, academiaId } },
    { status: 201 },
  );
};
