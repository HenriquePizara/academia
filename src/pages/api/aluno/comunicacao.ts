import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import { isComunicacaoTipo } from '../../../lib/comunicacao';
import {
  criarComunicacao, excluirComunicacao, getComunicacao, getConversa,
} from '../../../lib/comunicacao-queries';
import { erroResposta } from '../../../lib/clientes-http';

// Fase 5 — visão do aluno: agenda dele (confirma presença), chat com o
// treinador, feed do tenant (post/curtida/comentário) e notificações.
// Aluno não cria evento nem template.
async function aluno(cookies: Parameters<typeof getAuthUser>[0]) {
  const user = await getAuthUser(cookies);
  return user && user.role === 'aluno' ? user : null;
}

const semAcesso = () =>
  Response.json({ error: 'Acesso restrito a alunos' }, { status: 403 });
const naoEncontrado = () =>
  Response.json({ error: 'Registro não encontrado' }, { status: 404 });
const TIPOS_ALUNO = [
  'confirmar_presenca', 'mensagem', 'marcar_lidas', 'post', 'curtida',
  'comentario', 'notificacao_lida',
];

export const GET: APIRoute = async ({ cookies, url }) => {
  const user = await aluno(cookies);
  if (!user) return semAcesso();
  if (url.searchParams.get('conversa') === '1') {
    const dados = await getComunicacao(user);
    if (!dados.clienteId) return naoEncontrado();
    const conversa = await getConversa(user, dados.clienteId);
    return conversa ? Response.json(conversa) : naoEncontrado();
  }
  return Response.json(await getComunicacao(user));
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await aluno(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  if (!body || !isComunicacaoTipo(body.tipo) || !TIPOS_ALUNO.includes(body.tipo)) {
    return Response.json({ error: 'Tipo de comunicação inválido para aluno' }, { status: 400 });
  }
  try {
    const registro = await criarComunicacao(user, body.tipo, body.dados ?? body ?? {});
    return registro
      ? Response.json({ success: true, registro }, { status: 201 })
      : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};

export const DELETE: APIRoute = async ({ cookies, url }) => {
  const user = await aluno(cookies);
  if (!user) return semAcesso();
  const tipo = url.searchParams.get('tipo');
  const registroId = url.searchParams.get('registroId');
  if (!tipo || !registroId || !['post', 'comentario'].includes(tipo)) {
    return Response.json({ error: 'Aluno só exclui o próprio post/comentário' }, { status: 400 });
  }
  try {
    const ok = await excluirComunicacao(user, tipo, registroId);
    return ok ? Response.json({ success: true }) : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
