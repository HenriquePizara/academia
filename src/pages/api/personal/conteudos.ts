import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import {
  atualizarConteudo, criarConteudo, decidirLiberacao, excluirConteudo,
  liberarConteudo, painelConteudos,
} from '../../../lib/monetizacao-queries';
import { erroResposta } from '../../../lib/clientes-http';

// Fase F — gestão da biblioteca de conteúdos/cursos pelo treinador:
// criar/editar/excluir, liberar por aluno ou plano e confirmar pedido
// de acesso pago registrado pelo aluno (sem cobrança real).
async function treinador(cookies: Parameters<typeof getAuthUser>[0]) {
  const user = await getAuthUser(cookies);
  return user && (user.role === 'personal' || user.role === 'admin') ? user : null;
}

const semAcesso = () =>
  Response.json({ error: 'Acesso restrito a treinadores' }, { status: 403 });
const naoEncontrado = () =>
  Response.json({ error: 'Registro não encontrado nesta academia' }, { status: 404 });

export const GET: APIRoute = async ({ cookies }) => {
  const user = await treinador(cookies);
  if (!user) return semAcesso();
  return Response.json(await painelConteudos(user));
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinador(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  const acao = body?.acao;
  const dados = body?.dados ?? body ?? {};
  try {
    if (acao === 'criar') {
      return Response.json(
        { success: true, conteudo: await criarConteudo(user, dados) }, { status: 201 });
    }
    if (acao === 'atualizar') {
      const r = await atualizarConteudo(user, String(dados.conteudoId ?? ''), dados);
      return r ? Response.json({ success: true, conteudo: r }) : naoEncontrado();
    }
    if (acao === 'excluir') {
      const r = await excluirConteudo(user, String(dados.conteudoId ?? ''));
      return r ? Response.json({ success: true }) : naoEncontrado();
    }
    if (acao === 'liberar') {
      const r = await liberarConteudo(user, dados);
      return r ? Response.json({ success: true, ...r }) : naoEncontrado();
    }
    if (acao === 'decidir_liberacao') {
      const r = await decidirLiberacao(
        user, String(dados.liberacaoId ?? ''), dados.decisao);
      return r ? Response.json({ success: true, liberacao: r }) : naoEncontrado();
    }
    return Response.json({ error: 'Ação inválida' }, { status: 400 });
  } catch (e) { return erroResposta(e); }
};
