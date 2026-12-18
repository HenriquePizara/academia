// Fase 2 clientes CRM — helpers das APIs /api/personal/clientes*.
import { z } from 'zod';
import { getAuthUser } from './auth';
import { ETAPAS, isEtapa, validarCliente, type ClienteFiltros } from './clientes';
import type { CrmUser } from './clientes-queries';

export async function treinadorCrm(cookies: Parameters<typeof getAuthUser>[0]): Promise<CrmUser | null> {
  const user = await getAuthUser(cookies);
  return user && (user.role === 'personal' || user.role === 'admin') ? user : null;
}

export const semAcesso = () =>
  Response.json({ error: 'Acesso restrito a treinadores' }, { status: 403 });

export const naoEncontrado = () =>
  Response.json({ error: 'Cliente não encontrado nesta academia' }, { status: 404 });

export function erroResposta(e: unknown) {
  const msg = e instanceof Error ? e.message : 'Erro inesperado';
  const duplicado = /duplicate key|unique/i.test(msg);
  return Response.json(
    { error: duplicado ? 'Já existe cliente/etiqueta com esse dado nesta academia' : msg },
    { status: duplicado ? 409 : 400 },
  );
}

const uuidOuNulo = z.string().uuid().nullable().optional();

export const ClienteBodySchema = z.object({
  nome: z.string().min(2).max(255),
  email: z.string().max(255).nullable().optional(),
  telefone: z.string().max(32).nullable().optional(),
  dataNascimento: z.string().nullable().optional(),
  sexo: z.string().nullable().optional(),
  alturaCm: z.coerce.number().nullable().optional(),
  fotoUrl: z.string().max(2000).nullable().optional(),
  observacoes: z.string().max(5000).nullable().optional(),
  etapa: z.enum(ETAPAS).optional(),
  personalId: uuidOuNulo,
  userId: uuidOuNulo,
  etapaResponsavelId: uuidOuNulo,
  etapaPrazo: z.string().nullable().optional(),
  etiquetaIds: z.array(z.string().uuid()).optional(),
  etiquetas: z.array(z.string().max(80)).optional(),
});

/** Corpo JSON -> dados validados/normalizados, ou Response de erro 400. */
export function parseClienteBody(body: unknown) {
  const parsed = ClienteBodySchema.safeParse(body);
  if (!parsed.success) {
    return { erro: Response.json(
      { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }, { status: 400 },
    ) };
  }
  const d = parsed.data;
  const validado = validarCliente({
    nome: d.nome,
    email: d.email ?? '',
    telefone: d.telefone ?? '',
    dataNascimento: d.dataNascimento ?? '',
    sexo: d.sexo ?? '',
    alturaCm: d.alturaCm ?? '',
    fotoUrl: d.fotoUrl ?? '',
    observacoes: d.observacoes ?? '',
    etapa: d.etapa ?? '',
    etiquetas: (d.etiquetas ?? []).join('|'),
  });
  if (!validado.ok) {
    return { erro: Response.json({ error: validado.motivos.join('; ') }, { status: 400 }) };
  }
  return {
    dados: {
      ...validado.dados,
      personalId: d.personalId ?? null,
      userId: d.userId ?? null,
      etapaResponsavelId: d.etapaResponsavelId ?? null,
      etapaPrazo: d.etapaPrazo || null,
      etiquetaIds: d.etiquetaIds,
    },
  };
}

export function filtrosDaUrl(url: URL): ClienteFiltros {
  const q = url.searchParams;
  const mes = Number(q.get('aniversarianteMes'));
  const dia = Number(q.get('aniversarianteDia'));
  const etapa = q.get('etapa');
  return {
    busca: q.get('busca') || undefined,
    etapa: isEtapa(etapa) ? etapa : null,
    etiquetaId: q.get('etiquetaId') || null,
    responsavelId: q.get('responsavelId') || null,
    aniversarianteMes: mes >= 1 && mes <= 12 ? mes : null,
    aniversarianteDia: dia >= 1 && dia <= 31 ? dia : null,
    somentePreCadastros: q.get('preCadastros') === '1',
  };
}
