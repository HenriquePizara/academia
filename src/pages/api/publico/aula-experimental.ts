import type { APIRoute } from 'astro';
import { checarAntiSpam, slugValido } from '../../../lib/captacao';
import { registrarLeadExperimental } from '../../../lib/captacao-queries';
import {
  RATE_LIMITS, chavePublico, normalizarIp, rateLimiter, respostaRateLimit,
} from '../../../lib/rate-limit';

// Fase D — aula experimental da página pública (sem login). Gera lead
// (+ agendamento interno quando vem data). Mesmo anti-spam/rate limit
// da pré-avaliação; tenant só pelo slug.
export const POST: APIRoute = async ({ request, clientAddress }) => {
  const body = await request.json().catch(() => null);
  const slug = typeof body?.slug === 'string' ? body.slug : '';
  if (!slugValido(slug)) {
    return Response.json({ error: 'Academia não encontrada' }, { status: 404 });
  }
  const limite = rateLimiter.consume(
    chavePublico(normalizarIp(clientAddress), slug, 'aula-experimental'),
    RATE_LIMITS.publico.limit,
    RATE_LIMITS.publico.windowMs,
  );
  if (!limite.allowed) return respostaRateLimit(limite.retryAfterSeconds);
  const spam = checarAntiSpam(body ?? {}, Date.now(), process.env.JWT_SECRET ?? 'dev-sem-segredo');
  if (spam) return Response.json({ error: spam }, { status: 400 });
  try {
    const row = await registrarLeadExperimental(slug, body);
    if (!row) return Response.json({ error: 'Academia não encontrada' }, { status: 404 });
    return Response.json({
      success: true,
      mensagem: 'Pedido recebido! A academia vai confirmar sua aula experimental.',
      agendado: Boolean(row.agendaEventoId),
    }, { status: 201 });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : 'Dados inválidos' },
      { status: 400 },
    );
  }
};
