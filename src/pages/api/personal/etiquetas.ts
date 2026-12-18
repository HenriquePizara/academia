import type { APIRoute } from 'astro';
import { z } from 'zod';
import { criarEtiqueta, listarEtiquetas } from '../../../lib/clientes-queries';
import { erroResposta, semAcesso, treinadorCrm } from '../../../lib/clientes-http';

const Schema = z.object({
  nome: z.string().min(1).max(80),
  cor: z.string().max(16).nullable().optional(),
});

export const GET: APIRoute = async ({ cookies }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  return Response.json({ etiquetas: await listarEtiquetas(user.academiaId) });
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Nome da etiqueta obrigatório' }, { status: 400 });
  try {
    const etiqueta = await criarEtiqueta(user.academiaId, parsed.data.nome, parsed.data.cor);
    return Response.json({ success: true, etiqueta }, { status: 201 });
  } catch (e) { return erroResposta(e); }
};
