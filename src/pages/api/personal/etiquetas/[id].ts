import type { APIRoute } from 'astro';
import { z } from 'zod';
import { atualizarEtiqueta, excluirEtiqueta } from '../../../../lib/clientes-queries';
import { erroResposta, semAcesso, treinadorCrm } from '../../../../lib/clientes-http';

const Schema = z.object({
  nome: z.string().min(1).max(80),
  cor: z.string().max(16).nullable().optional(),
});

export const PUT: APIRoute = async ({ cookies, params, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Nome da etiqueta obrigatório' }, { status: 400 });
  try {
    const etiqueta = await atualizarEtiqueta(user.academiaId, params.id!, parsed.data);
    return etiqueta
      ? Response.json({ success: true, etiqueta })
      : Response.json({ error: 'Etiqueta não encontrada' }, { status: 404 });
  } catch (e) { return erroResposta(e); }
};

export const DELETE: APIRoute = async ({ cookies, params }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const ok = await excluirEtiqueta(user.academiaId, params.id!);
  return ok
    ? Response.json({ success: true })
    : Response.json({ error: 'Etiqueta não encontrada' }, { status: 404 });
};
