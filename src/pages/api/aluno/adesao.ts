import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import { clienteDoAluno } from '../../../lib/prescricao-queries';
import {
  criarMeta, definirMetaAtiva, getAdesao, registrarCheck, registrarDiario,
} from '../../../lib/adesao-queries';
import { erroResposta } from '../../../lib/clientes-http';

// Fase C — adesão do aluno: lê diário/metas/orientações/ativos próprios
// e registra diário, check de meta e meta própria. Resolve pelo login;
// sem cadastro vinculado, 404 claro. Nunca recebe clienteId do cliente.
async function contexto(cookies: Parameters<typeof getAuthUser>[0]) {
  const user = await getAuthUser(cookies);
  if (!user || user.role !== 'aluno') return null;
  const cliente = await clienteDoAluno(user);
  return cliente ? { user, cliente } : null;
}

const semCadastro = () => Response.json(
  { error: 'Seu login ainda não está vinculado a um cadastro de cliente. Fale com seu personal.' },
  { status: 404 },
);

export const GET: APIRoute = async ({ cookies }) => {
  const ctx = await contexto(cookies);
  if (!ctx) return semCadastro();
  const dados = await getAdesao(ctx.user, ctx.cliente.id);
  return dados ? Response.json(dados) : semCadastro();
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const ctx = await contexto(cookies);
  if (!ctx) return semCadastro();
  const body = await request.json().catch(() => null);
  const acao = body?.acao;
  const dados = body?.dados ?? body ?? {};
  try {
    let registro: unknown = null;
    if (acao === 'diario') {
      registro = await registrarDiario(ctx.user, ctx.cliente.id, dados);
    } else if (acao === 'meta') {
      registro = await criarMeta(ctx.user, ctx.cliente.id, dados);
    } else if (acao === 'check') {
      if (!dados.metaId) {
        return Response.json({ error: 'metaId é obrigatório' }, { status: 400 });
      }
      registro = await registrarCheck(ctx.user, ctx.cliente.id, dados.metaId, dados);
    } else if (acao === 'meta_ativa') {
      if (!dados.metaId) {
        return Response.json({ error: 'metaId é obrigatório' }, { status: 400 });
      }
      registro = await definirMetaAtiva(
        ctx.user, ctx.cliente.id, dados.metaId, dados.ativo === true);
    } else {
      return Response.json({ error: 'Ação inválida' }, { status: 400 });
    }
    return registro
      ? Response.json({ success: true, registro }, { status: 201 })
      : semCadastro();
  } catch (e) { return erroResposta(e); }
};
