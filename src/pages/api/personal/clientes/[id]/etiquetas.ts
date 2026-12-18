import type { APIRoute } from 'astro';
import { z } from 'zod';
import { desvincularEtiqueta, vincularEtiqueta } from '../../../../../lib/clientes-queries';
import { erroResposta, naoEncontrado, semAcesso, treinadorCrm } from '../../../../../lib/clientes-http';

const Schema = z.object({ etiquetaId: z.string().uuid() });

async function executar(cookies: Parameters<typeof treinadorCrm>[0], id: string, request: Request, vincular: boolean) {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'etiquetaId inválido' }, { status: 400 });
  try {
    const cliente = vincular
      ? await vincularEtiqueta(user, id, parsed.data.etiquetaId)
      : await desvincularEtiqueta(user, id, parsed.data.etiquetaId);
    return cliente ? Response.json({ success: true, cliente }) : naoEncontrado();
  } catch (e) { return erroResposta(e); }
}

export const POST: APIRoute = async ({ cookies, params, request }) =>
  executar(cookies, params.id!, request, true);

export const DELETE: APIRoute = async ({ cookies, params, request }) =>
  executar(cookies, params.id!, request, false);
