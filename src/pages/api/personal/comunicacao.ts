import type { APIRoute } from 'astro';
import { isComunicacaoTipo } from '../../../lib/comunicacao';
import {
  criarComunicacao, excluirComunicacao, getComunicacao, getConversa,
} from '../../../lib/comunicacao-queries';
import { erroResposta, semAcesso, treinadorCrm } from '../../../lib/clientes-http';
import { temPermissao } from '../../../lib/plataforma-queries';

// Fase 5 comunicação do treinador: GET agenda/chat/feed/templates/
// notificações (ou ?clienteId= para as mensagens de uma conversa);
// POST cria por `tipo` (evento, mensagem, post, curtida, comentario,
// template, render_template, marcar_lidas, notificacao_lida);
// DELETE ?tipo=&registroId= exclui com moderação.
const naoEncontrado = () =>
  Response.json({ error: 'Registro não encontrado nesta academia' }, { status: 404 });

export const GET: APIRoute = async ({ cookies, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  if (!(await temPermissao(user, 'comunicacao'))) {
    return Response.json({ error: 'Sem permissão de comunicacao nesta academia' }, { status: 403 });
  }
  const clienteId = url.searchParams.get('clienteId');
  if (clienteId) {
    const conversa = await getConversa(user, clienteId);
    return conversa ? Response.json(conversa) : naoEncontrado();
  }
  return Response.json(await getComunicacao(user));
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  if (!(await temPermissao(user, 'comunicacao'))) {
    return Response.json({ error: 'Sem permissão de comunicacao nesta academia' }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!body || !isComunicacaoTipo(body.tipo) || body.tipo === 'confirmar_presenca') {
    return Response.json({ error: 'Tipo de comunicação inválido' }, { status: 400 });
  }
  try {
    const registro = await criarComunicacao(user, body.tipo, body.dados ?? body ?? {});
    return registro
      ? Response.json({ success: true, registro }, { status: 201 })
      : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};

export const DELETE: APIRoute = async ({ cookies, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  if (!(await temPermissao(user, 'comunicacao'))) {
    return Response.json({ error: 'Sem permissão de comunicacao nesta academia' }, { status: 403 });
  }
  const tipo = url.searchParams.get('tipo');
  const registroId = url.searchParams.get('registroId');
  if (!tipo || !registroId) {
    return Response.json({ error: 'tipo e registroId são obrigatórios' }, { status: 400 });
  }
  try {
    const ok = await excluirComunicacao(user, tipo, registroId);
    return ok ? Response.json({ success: true }) : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
