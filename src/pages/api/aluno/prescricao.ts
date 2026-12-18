import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import { isRegistroTipo } from '../../../lib/prescricao';
import {
  clienteDoAluno, criarRegistro, excluirRegistro, getPrescricao,
} from '../../../lib/prescricao-queries';
import { erroResposta } from '../../../lib/clientes-http';

// Fase 3 — visão do aluno: lê a própria prescrição (sem notas internas) e
// registra feedback/diário. Sem cadastro de cliente vinculado, 404 claro.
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
  const dados = await getPrescricao(ctx.user, ctx.cliente.id);
  return dados ? Response.json(dados) : semCadastro();
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const ctx = await contexto(cookies);
  if (!ctx) return semCadastro();
  const body = await request.json().catch(() => null);
  if (!body || !isRegistroTipo(body.tipo)) {
    return Response.json({ error: 'Tipo de registro inválido' }, { status: 400 });
  }
  try {
    const registro = await criarRegistro(ctx.user, ctx.cliente.id, body.tipo, body.dados ?? body);
    return registro
      ? Response.json({ success: true, registro }, { status: 201 })
      : semCadastro();
  } catch (e) { return erroResposta(e); }
};

export const DELETE: APIRoute = async ({ cookies, url }) => {
  const ctx = await contexto(cookies);
  if (!ctx) return semCadastro();
  const tipo = url.searchParams.get('tipo');
  const registroId = url.searchParams.get('registroId');
  if (!isRegistroTipo(tipo) || !registroId) {
    return Response.json({ error: 'tipo e registroId são obrigatórios' }, { status: 400 });
  }
  try {
    const ok = await excluirRegistro(ctx.user, ctx.cliente.id, tipo, registroId);
    return ok ? Response.json({ success: true }) : semCadastro();
  } catch (e) { return erroResposta(e); }
};
