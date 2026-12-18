import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getAuthUser } from '../../../lib/auth';
import { criarCupom, listarCupons } from '../../../lib/comercial-queries';

const Schema = z.object({
  codigo: z.string().min(3).max(64),
  tipo: z.enum(['PERCENTUAL', 'FIXO']),
  valor: z.coerce.number().int().min(1),
  validade: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  limiteUsos: z.coerce.number().int().min(1).nullable().optional(),
  produtoId: z.string().uuid().nullable().optional(),
}).refine((d) => d.tipo !== 'PERCENTUAL' || d.valor <= 100, { message: 'Percentual máximo é 100' });

async function treinador(cookies: Parameters<typeof getAuthUser>[0]) {
  const user = await getAuthUser(cookies);
  return user && (user.role === 'personal' || user.role === 'admin') ? user : null;
}

export const GET: APIRoute = async ({ cookies }) => {
  const user = await treinador(cookies);
  if (!user) return Response.json({ error: 'Acesso restrito a treinadores' }, { status: 403 });
  return Response.json({ cupons: await listarCupons(user.academiaId) });
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinador(cookies);
  if (!user) return Response.json({ error: 'Acesso restrito a treinadores' }, { status: 403 });
  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }, { status: 400 });
  try {
    const cupom = await criarCupom({ ...parsed.data, academiaId: user.academiaId });
    return Response.json({ success: true, cupom }, { status: 201 });
  } catch {
    return Response.json({ error: 'Código de cupom já existe nesta academia' }, { status: 409 });
  }
};
