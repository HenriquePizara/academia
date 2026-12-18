import type { APIRoute } from 'astro';
import { criarCliente, listarClientes } from '../../../lib/clientes-queries';
import { erroResposta, filtrosDaUrl, parseClienteBody, semAcesso, treinadorCrm } from '../../../lib/clientes-http';

export const GET: APIRoute = async ({ cookies, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  return Response.json({ clientes: await listarClientes(user, filtrosDaUrl(url)) });
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const { dados, erro } = parseClienteBody(await request.json().catch(() => null));
  if (erro || !dados) return erro!;
  try {
    const cliente = await criarCliente(user, dados);
    return Response.json({ success: true, cliente }, { status: 201 });
  } catch (e) { return erroResposta(e); }
};
