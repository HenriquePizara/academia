import type { APIRoute } from 'astro';
import { checarAntiSpam, slugValido } from '../../../lib/captacao';
import { registrarPreAvaliacao } from '../../../lib/captacao-queries';
import {
  RATE_LIMITS, chavePublico, normalizarIp, rateLimiter, respostaRateLimit,
} from '../../../lib/rate-limit';

// Fase D — pré-avaliação pública por link (sem login). Tenant só pelo
// slug; rate limit por IP+slug; honeypot + tempo mínimo anti-spam;
// validação server-side em lib/captacao.ts. Resposta não vaza nada
// além da confirmação.
export const POST: APIRoute = async ({ request, clientAddress }) => {
  const body = await request.json().catch(() => null);
  const slug = typeof body?.slug === 'string' ? body.slug : '';
  if (!slugValido(slug)) {
    return Response.json({ error: 'Academia não encontrada' }, { status: 404 });
  }
  const limite = rateLimiter.consume(
    chavePublico(normalizarIp(clientAddress), slug, 'pre-avaliacao'),
    RATE_LIMITS.publico.limit,
    RATE_LIMITS.publico.windowMs,
  );
  if (!limite.allowed) return respostaRateLimit(limite.retryAfterSeconds);
  const spam = checarAntiSpam(body ?? {}, Date.now(), process.env.JWT_SECRET ?? 'dev-sem-segredo');
  if (spam) return Response.json({ error: spam }, { status: 400 });
  try {
    const row = await registrarPreAvaliacao(slug, body);
    if (!row) return Response.json({ error: 'Academia não encontrada' }, { status: 404 });
    return Response.json({
      success: true,
      mensagem: 'Pré-avaliação recebida! A academia vai entrar em contato.',
      parqAlerta: row.parqAlerta,
    }, { status: 201 });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'Dados inválidos' },
      { status: 400 },
    );
  }
};
