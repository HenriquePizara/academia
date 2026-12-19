import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import { clienteDoAluno } from '../../../lib/prescricao-queries';
import {
  definirRankingOptin, operacaoAluno, registrarCarga, registrarCheckin,
} from '../../../lib/operacao-queries';
import { erroResposta } from '../../../lib/clientes-http';

// Fase E — operação do aluno: frequência/check-in próprio, turmas da
// academia, progressão de cargas/PR, pontos e ranking opt-in. Resolve
// pelo login; nunca recebe clienteId do corpo.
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
  const dados = await operacaoAluno(ctx.user, ctx.cliente.id);
  return dados ? Response.json(dados) : semCadastro();
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const ctx = await contexto(cookies);
  if (!ctx) return semCadastro();
  const body = await request.json().catch(() => null);
  const acao = body?.acao;
  const dados = body?.dados ?? body ?? {};
  try {
    if (acao === 'checkin') {
      const r = await registrarCheckin(ctx.user, ctx.cliente.id, dados, 'ALUNO');
      return r ? Response.json({ success: true, ...r }, { status: 201 }) : semCadastro();
    }
    if (acao === 'carga') {
      const r = await registrarCarga(
        ctx.user, ctx.cliente.id, String(dados.exercicioId ?? ''), dados);
      return r ? Response.json({ success: true, ...r }, { status: 201 })
        : Response.json({ error: 'Exercício não encontrado nesta academia' }, { status: 404 });
    }
    if (acao === 'ranking_optin') {
      const r = await definirRankingOptin(ctx.user, ctx.cliente.id, dados.optin === true);
      return r ? Response.json({ success: true, cliente: r }) : semCadastro();
    }
    return Response.json({ error: 'Ação inválida' }, { status: 400 });
  } catch (e) { return erroResposta(e); }
};
