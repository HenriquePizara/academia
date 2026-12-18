import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import { getFinanceiro } from '../../../lib/financeiro-queries';

// Fase 6 — visão do aluno: só as cobranças/transações, pedidos e
// contestações dele. Aluno não lança nem movimenta nada.
async function aluno(cookies: Parameters<typeof getAuthUser>[0]) {
  const user = await getAuthUser(cookies);
  return user && user.role === 'aluno' ? user : null;
}

const semAcesso = () =>
  Response.json({ error: 'Acesso restrito a alunos' }, { status: 403 });

export const GET: APIRoute = async ({ cookies, url }) => {
  const user = await aluno(cookies);
  if (!user) return semAcesso();
  return Response.json(await getFinanceiro(user, url.searchParams.get('mes')));
};

export const POST: APIRoute = async ({ cookies }) => {
  const user = await aluno(cookies);
  if (!user) return semAcesso();
  return Response.json(
    { error: 'Aluno não lança nem altera o financeiro' }, { status: 403 },
  );
};
