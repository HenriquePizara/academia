import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import { clienteDoAluno } from '../../../lib/prescricao-queries';
import { conteudosAluno, pedirAcessoConteudo } from '../../../lib/monetizacao-queries';
import { erroResposta } from '../../../lib/clientes-http';

// Fase F — biblioteca de conteúdos/cursos do aluno: gratuitos e pagos
// liberados (por aluno/plano). Pago não liberado não expõe corpo/URL;
// aluno registra pedido de acesso e o treinador confirma.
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
  return Response.json({ conteudos: await conteudosAluno(ctx.user, ctx.cliente.id) });
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const ctx = await contexto(cookies);
  if (!ctx) return semCadastro();
  const body = await request.json().catch(() => null);
  const dados = body?.dados ?? body ?? {};
  try {
    const r = await pedirAcessoConteudo(
      ctx.user, ctx.cliente, String(dados.conteudoId ?? ''));
    return r
      ? Response.json({ success: true, ...r }, { status: r.jaExistia ? 200 : 201 })
      : Response.json({ error: 'Conteúdo não encontrado nesta academia' }, { status: 404 });
  } catch (e) { return erroResposta(e); }
};
