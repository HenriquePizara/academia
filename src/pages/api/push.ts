import type { APIRoute } from 'astro';
import { getAuthUser } from '../../lib/auth';
import { resolverConfigVapid, validarSubscription } from '../../lib/push';
import {
  contarDispositivos, enviarPushParaUsuario, removerSubscription, salvarSubscription,
} from '../../lib/push-queries';
import { rateLimiter, respostaRateLimit } from '../../lib/rate-limit';

// Web Push do usuário logado (qualquer papel): chave pública, inscrição
// do dispositivo, remoção e envio de teste para si mesmo.
const semAcesso = () => Response.json({ error: 'Faça login para continuar' }, { status: 401 });

export const GET: APIRoute = async ({ cookies }) => {
  const user = await getAuthUser(cookies);
  if (!user) return semAcesso();
  const config = resolverConfigVapid();
  return Response.json({
    configurado: Boolean(config),
    publicKey: config?.publicKey ?? null,
    dispositivos: await contarDispositivos(user),
  }, { headers: { 'Cache-Control': 'no-store' } });
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await getAuthUser(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);

  if (body?.acao === 'teste') {
    const limite = rateLimiter.consume(`push-teste:${user.id}`, 5, 60 * 60_000);
    if (!limite.allowed) return respostaRateLimit(limite.retryAfterSeconds);
    const resultado = await enviarPushParaUsuario(
      user.academiaId, user.id,
      'Notificações ativadas',
      'É assim que os avisos da academia vão chegar neste aparelho.',
      user.role === 'aluno' ? '/app/comunicacao' : '/app/personal/comunicacao',
      'TESTE',
    );
    return Response.json({ success: resultado.enviados > 0, ...resultado });
  }

  const validada = validarSubscription(body?.subscription ?? body);
  if (!validada.ok) return Response.json({ error: validada.erro }, { status: 400 });
  if (!resolverConfigVapid()) {
    return Response.json({ error: 'Notificações ainda não configuradas' }, { status: 503 });
  }
  await salvarSubscription(user, validada.dados, request.headers.get('user-agent'));
  return Response.json(
    { success: true, dispositivos: await contarDispositivos(user) },
    { status: 201 },
  );
};

export const DELETE: APIRoute = async ({ cookies, request }) => {
  const user = await getAuthUser(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : '';
  if (!endpoint) return Response.json({ error: 'Endpoint obrigatório' }, { status: 400 });
  const removido = await removerSubscription(user, endpoint);
  return Response.json({ success: removido, dispositivos: await contarDispositivos(user) });
};
