import type { APIRoute } from 'astro';
import { isPlataformaTipo } from '../../../lib/plataforma';
import {
  criarPlataforma, ErroPlataforma, excluirPlataforma, getPlataforma,
} from '../../../lib/plataforma-queries';
import { semAcesso, treinadorCrm } from '../../../lib/clientes-http';

// Fase 7 plataforma do treinador/admin: GET bundle (permissões, config,
// modelos, chaves/webhooks mascarados, entregas, relatórios/copiloto/
// NPS conforme permissão); POST cria/age por `tipo`; DELETE exclui.
// Segredo de webhook e chave de API só aparecem na resposta da criação.
const naoEncontrado = () =>
  Response.json({ error: 'Registro não encontrado nesta academia' }, { status: 404 });

function erro(e: unknown) {
  if (e instanceof ErroPlataforma) {
    return Response.json({ error: e.message }, { status: e.status });
  }
  const msg = e instanceof Error ? e.message : 'Erro inesperado';
  const duplicado = /duplicate key|unique/i.test(msg);
  return Response.json(
    { error: duplicado ? 'Já existe registro com esse dado nesta academia' : msg },
    { status: duplicado ? 409 : 400 },
  );
}

export const GET: APIRoute = async ({ cookies }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  try {
    return Response.json(await getPlataforma(user));
  } catch (e) { return erro(e); }
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  if (!body || !isPlataformaTipo(body.tipo)) {
    return Response.json({ error: 'Tipo de plataforma inválido' }, { status: 400 });
  }
  try {
    const registro = await criarPlataforma(user, body.tipo, body.dados ?? body ?? {});
    return registro
      ? Response.json({ success: true, registro }, { status: 201 })
      : naoEncontrado();
  } catch (e) { return erro(e); }
};

export const DELETE: APIRoute = async ({ cookies, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const tipo = url.searchParams.get('tipo');
  const registroId = url.searchParams.get('registroId');
  if (!tipo || !registroId) {
    return Response.json({ error: 'tipo e registroId são obrigatórios' }, { status: 400 });
  }
  try {
    const ok = await excluirPlataforma(user, tipo, registroId);
    return ok ? Response.json({ success: true }) : naoEncontrado();
  } catch (e) { return erro(e); }
};
