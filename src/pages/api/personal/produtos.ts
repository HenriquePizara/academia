import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getAuthUser } from '../../../lib/auth';
import { criarProdutoComPreco, listarProdutos } from '../../../lib/comercial-queries';

const Schema = z.object({
  nome: z.string().min(2).max(255),
  descricao: z.string().max(2000).optional(),
  tipo: z.enum(['PLANO', 'EVENTO', 'AVULSO', 'SUPLEMENTO']).default('PLANO'),
  status: z.enum(['ATIVO', 'RASCUNHO', 'INATIVO']).default('RASCUNHO'),
  duracaoDias: z.coerce.number().int().min(1).max(3650).default(30),
  vagas: z.coerce.number().int().min(1).nullable().optional(),
  valorCentavos: z.coerce.number().int().min(1),
  parcelasMax: z.coerce.number().int().min(1).max(12).default(1),
  recorrente: z.boolean().default(false),
  // Fase F: vitrine da loja (suplementos/produtos do tenant).
  categoria: z.string().max(80).nullable().optional(),
  imagemUrl: z.string().url().max(2000).nullable().optional(),
  estoque: z.coerce.number().int().min(0).nullable().optional(),
  vitrine: z.boolean().default(true),
});

async function treinador(cookies: Parameters<typeof getAuthUser>[0]) {
  const user = await getAuthUser(cookies);
  return user && (user.role === 'personal' || user.role === 'admin') ? user : null;
}

export const GET: APIRoute = async ({ cookies }) => {
  const user = await treinador(cookies);
  if (!user) return Response.json({ error: 'Acesso restrito a treinadores' }, { status: 403 });
  return Response.json({ produtos: await listarProdutos(user.academiaId) });
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinador(cookies);
  if (!user) return Response.json({ error: 'Acesso restrito a treinadores' }, { status: 403 });
  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }, { status: 400 });
  const res = await criarProdutoComPreco({ ...parsed.data, academiaId: user.academiaId });
  return Response.json({ success: true, ...res }, { status: 201 });
};
