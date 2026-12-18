import type { APIRoute } from 'astro';
import { z } from 'zod';
import { ETAPAS } from '../../../../../lib/clientes';
import { atualizarEtapa } from '../../../../../lib/clientes-queries';
import { erroResposta, naoEncontrado, semAcesso, treinadorCrm } from '../../../../../lib/clientes-http';

const Schema = z.object({
  etapa: z.enum(ETAPAS),
  responsavelId: z.string().uuid().nullable().optional(),
  prazo: z.string().nullable().optional(),
});

export const PUT: APIRoute = async ({ cookies, params, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Etapa inválida' }, { status: 400 });
  try {
    const cliente = await atualizarEtapa(user, params.id!, parsed.data);
    return cliente ? Response.json({ success: true, cliente }) : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
