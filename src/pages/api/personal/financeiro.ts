import type { APIRoute } from 'astro';
import { csvTransacoes, isFinanceiroTipo } from '../../../lib/financeiro';
import {
  criarFinanceiro, excluirFinanceiro, getFinanceiro,
} from '../../../lib/financeiro-queries';
import { erroResposta, semAcesso, treinadorCrm } from '../../../lib/clientes-http';
import { temPermissao } from '../../../lib/plataforma-queries';

// Fase 6 financeiro do treinador: GET livro/relatórios/saques/contestações
// (?mes=aaaa-mm; ?formato=csv exporta as transações visíveis); POST cria ou
// movimenta por `tipo`; DELETE ?tipo=&registroId= exclui registro aberto.
// Nenhum dinheiro se move: saque é solicitação e contestação é registro.
const naoEncontrado = () =>
  Response.json({ error: 'Registro não encontrado nesta academia' }, { status: 404 });

export const GET: APIRoute = async ({ cookies, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  if (!(await temPermissao(user, 'financeiro'))) {
    return Response.json({ error: 'Sem permissão de financeiro nesta academia' }, { status: 403 });
  }
  const dados = await getFinanceiro(user, url.searchParams.get('mes'));
  if (url.searchParams.get('formato') === 'csv') {
    return new Response(csvTransacoes(dados.transacoes as any), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="financeiro-${dados.mes}.csv"`,
      },
    });
  }
  return Response.json(dados);
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  if (!(await temPermissao(user, 'financeiro'))) {
    return Response.json({ error: 'Sem permissão de financeiro nesta academia' }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!body || !isFinanceiroTipo(body.tipo)) {
    return Response.json({ error: 'Tipo financeiro inválido' }, { status: 400 });
  }
  try {
    const registro = await criarFinanceiro(user, body.tipo, body.dados ?? body ?? {});
    return registro
      ? Response.json({ success: true, registro }, { status: 201 })
      : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};

export const DELETE: APIRoute = async ({ cookies, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  if (!(await temPermissao(user, 'financeiro'))) {
    return Response.json({ error: 'Sem permissão de financeiro nesta academia' }, { status: 403 });
  }
  const tipo = url.searchParams.get('tipo');
  const registroId = url.searchParams.get('registroId');
  if (!tipo || !registroId) {
    return Response.json({ error: 'tipo e registroId são obrigatórios' }, { status: 400 });
  }
  try {
    const ok = await excluirFinanceiro(user, tipo, registroId);
    return ok ? Response.json({ success: true }) : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
