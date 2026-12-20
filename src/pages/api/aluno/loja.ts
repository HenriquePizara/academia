import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import { clienteDoAluno } from '../../../lib/prescricao-queries';
import { lojaAluno, pedirProdutoAluno } from '../../../lib/monetizacao-queries';
import { erroResposta } from '../../../lib/clientes-http';

// Fase F — loja da academia para o aluno: vitrine do tenant e pedido
// interno registrado (sem cobrança real; treinador confirma/entrega).
// Resolve pelo login; nunca recebe academiaId/clienteId do corpo.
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
  return Response.json(await lojaAluno(ctx.user));
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const ctx = await contexto(cookies);
  if (!ctx) return semCadastro();
  const body = await request.json().catch(() => null);
  const dados = body?.dados ?? body ?? {};
  try {
    const r = await pedirProdutoAluno(ctx.user, ctx.cliente, dados);
    return Response.json({ success: true, ...r }, { status: 201 });
  } catch (e) { return erroResposta(e); }
};
