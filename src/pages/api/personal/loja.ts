import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import {
  atualizarProdutoLoja, atualizarStatusPedido, painelLoja,
} from '../../../lib/monetizacao-queries';
import { erroResposta } from '../../../lib/clientes-http';

// Fase F — gestão da loja pelo treinador: painel (produtos/cupons/
// pedidos), confirmar/entregar/cancelar pedido interno do aluno e
// ajuste de vitrine/estoque. Sem cobrança real (Mercado Pago fora).
async function treinador(cookies: Parameters<typeof getAuthUser>[0]) {
  const user = await getAuthUser(cookies);
  return user && (user.role === 'personal' || user.role === 'admin') ? user : null;
}

const semAcesso = () =>
  Response.json({ error: 'Acesso restrito a treinadores' }, { status: 403 });

export const GET: APIRoute = async ({ cookies }) => {
  const user = await treinador(cookies);
  if (!user) return semAcesso();
  return Response.json(await painelLoja(user));
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinador(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  const acao = body?.acao;
  const dados = body?.dados ?? body ?? {};
  try {
    if (acao === 'atualizar_pedido') {
      const r = await atualizarStatusPedido(user, String(dados.pedidoId ?? ''), dados.status);
      return r
        ? Response.json({ success: true, pedido: r })
        : Response.json({ error: 'Pedido não encontrado nesta academia' }, { status: 404 });
    }
    if (acao === 'atualizar_produto') {
      const r = await atualizarProdutoLoja(user, String(dados.produtoId ?? ''), dados);
      return r
        ? Response.json({ success: true, produto: r })
        : Response.json({ error: 'Produto não encontrado nesta academia' }, { status: 404 });
    }
    return Response.json({ error: 'Ação inválida' }, { status: 400 });
  } catch (e) { return erroResposta(e); }
};
