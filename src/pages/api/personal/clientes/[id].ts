import type { APIRoute } from 'astro';
import { atualizarCliente, excluirCliente, getCliente } from '../../../../lib/clientes-queries';
import { erroResposta, naoEncontrado, parseClienteBody, semAcesso, treinadorCrm } from '../../../../lib/clientes-http';

export const GET: APIRoute = async ({ cookies, params }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const cliente = await getCliente(user, params.id!);
  return cliente ? Response.json({ cliente }) : naoEncontrado();
};

export const PUT: APIRoute = async ({ cookies, params, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const { dados, erro } = parseClienteBody(await request.json().catch(() => null));
  if (erro || !dados) return erro!;
  try {
    const cliente = await atualizarCliente(user, params.id!, dados);
    return cliente ? Response.json({ success: true, cliente }) : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};

export const DELETE: APIRoute = async ({ cookies, params }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const ok = await excluirCliente(user, params.id!);
  return ok ? Response.json({ success: true }) : naoEncontrado();
};
