import type { APIRoute } from 'astro';
import {
  criarMeta, criarOrientacao, definirMetaAtiva, getAdesao,
} from '../../../../../lib/adesao-queries';
import {
  erroResposta, naoEncontrado, semAcesso, treinadorCrm,
} from '../../../../../lib/clientes-http';

// Fase C — adesão do cliente na visão do treinador: GET diário/metas/
// orientações; POST cria meta ou orientação visível ao aluno, ou
// inativa/reativa meta. Cliente fora da visibilidade = 404.
export const GET: APIRoute = async ({ cookies, params }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const dados = await getAdesao(user, params.id!);
  return dados ? Response.json(dados) : naoEncontrado();
};

export const POST: APIRoute = async ({ cookies, params, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  const acao = body?.acao;
  const dados = body?.dados ?? body ?? {};
  try {
    let registro: unknown = null;
    if (acao === 'meta') {
      registro = await criarMeta(user, params.id!, dados);
    } else if (acao === 'orientacao') {
      registro = await criarOrientacao(user, params.id!, dados);
    } else if (acao === 'meta_ativa') {
      if (!dados.metaId) {
        return Response.json({ error: 'metaId é obrigatório' }, { status: 400 });
      }
      registro = await definirMetaAtiva(user, params.id!, dados.metaId, dados.ativo === true);
    } else {
      return Response.json({ error: 'Ação inválida' }, { status: 400 });
    }
    return registro
      ? Response.json({ success: true, registro }, { status: 201 })
      : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
