import type { APIRoute } from 'astro';
import { z } from 'zod';
import { ENTREGAS } from '../../../../../lib/clientes';
import { atualizarEntrega } from '../../../../../lib/clientes-queries';
import { erroResposta, naoEncontrado, semAcesso, treinadorCrm } from '../../../../../lib/clientes-http';

const Schema = z.object({
  tipo: z.enum(ENTREGAS),
  concluida: z.boolean().optional(),
  prazo: z.string().nullable().optional(),
  responsavelId: z.string().uuid().nullable().optional(),
  observacoes: z.string().max(2000).nullable().optional(),
});

export const PUT: APIRoute = async ({ cookies, params, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Entrega inválida' }, { status: 400 });
  try {
    const entrega = await atualizarEntrega(user, params.id!, parsed.data);
    return entrega ? Response.json({ success: true, entrega }) : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
