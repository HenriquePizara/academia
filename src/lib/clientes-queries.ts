// Fase 2 clientes CRM — acesso ao banco. Toda query filtra por academiaId.
// Visibilidade (mesma regra dos alunos): admin vê todo o tenant; personal
// vê os clientes dele, os sem personal vinculado e os da etapa dele.
import { and, asc, eq, inArray, isNull, or, sql as dsql } from 'drizzle-orm';
import { db, schema } from '../db/client';
import {
  ENTREGAS, filtrarClientes, lerCsvImportacao,
  type ClienteFiltros, type ClienteInput, type EntregaTipo, type Etapa,
  type LinhaRejeitada,
} from './clientes';

export interface CrmUser {
  id: string;
  role: 'admin' | 'personal' | 'aluno';
  academiaId: string;
}

function condicaoVisibilidade(user: CrmUser) {
  if (user.role === 'admin') return undefined;
  return or(
    eq(schema.clientes.personalId, user.id),
    isNull(schema.clientes.personalId),
    eq(schema.clientes.etapaResponsavelId, user.id),
  );
}

export async function listarResponsaveis(academiaId: string) {
  return db
    .select({ id: schema.users.id, nome: schema.users.nome, role: schema.users.role })
    .from(schema.users)
    .where(and(
      eq(schema.users.academiaId, academiaId),
      eq(schema.users.ativo, true),
      or(eq(schema.users.role, 'personal'), eq(schema.users.role, 'admin')),
    ))
    .orderBy(asc(schema.users.nome));
}

export async function listarEtiquetas(academiaId: string) {
  const etiquetas = await db.select().from(schema.etiquetas)
    .where(eq(schema.etiquetas.academiaId, academiaId))
    .orderBy(asc(schema.etiquetas.nome));
  const vinculos = await db.select().from(schema.clienteEtiquetas)
    .where(eq(schema.clienteEtiquetas.academiaId, academiaId));
  return etiquetas.map((e) => ({
    ...e,
    totalClientes: vinculos.filter((v) => v.etiquetaId === e.id).length,
  }));
}

async function anexarEtiquetasEEntregas<T extends { id: string }>(academiaId: string, clientes: T[]) {
  if (clientes.length === 0) return clientes.map((c) => ({ ...c, etiquetas: [] as { id: string; nome: string; cor: string | null }[], etiquetaIds: [] as string[], entregasConcluidas: 0, entregasTotal: 0 }));
  const ids = clientes.map((c) => c.id);
  const [vinculos, etiquetas, entregas] = await Promise.all([
    db.select().from(schema.clienteEtiquetas).where(and(
      eq(schema.clienteEtiquetas.academiaId, academiaId),
      inArray(schema.clienteEtiquetas.clienteId, ids),
    )),
    db.select().from(schema.etiquetas).where(eq(schema.etiquetas.academiaId, academiaId)),
    db.select().from(schema.clienteEntregas).where(and(
      eq(schema.clienteEntregas.academiaId, academiaId),
      inArray(schema.clienteEntregas.clienteId, ids),
    )),
  ]);
  const etiquetaPorId = new Map(etiquetas.map((e) => [e.id, e]));
  return clientes.map((c) => {
    const tags = vinculos
      .filter((v) => v.clienteId === c.id)
      .map((v) => etiquetaPorId.get(v.etiquetaId))
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .map((e) => ({ id: e.id, nome: e.nome, cor: e.cor }));
    const minhas = entregas.filter((e) => e.clienteId === c.id);
    return {
      ...c,
      etiquetas: tags,
      etiquetaIds: tags.map((t) => t.id),
      entregasConcluidas: minhas.filter((e) => e.concluida).length,
      entregasTotal: minhas.length,
    };
  });
}

export async function listarClientes(user: CrmUser, filtros: ClienteFiltros = {}) {
  const vis = condicaoVisibilidade(user);
  const rows = await db.select().from(schema.clientes)
    .where(and(eq(schema.clientes.academiaId, user.academiaId), ...(vis ? [vis] : [])))
    .orderBy(asc(schema.clientes.nome));
  const comTags = await anexarEtiquetasEEntregas(user.academiaId, rows);
  return filtrarClientes(comTags, filtros);
}

export async function getCliente(user: CrmUser, clienteId: string) {
  const vis = condicaoVisibilidade(user);
  const [row] = await db.select().from(schema.clientes)
    .where(and(
      eq(schema.clientes.id, clienteId),
      eq(schema.clientes.academiaId, user.academiaId),
      ...(vis ? [vis] : []),
    )).limit(1);
  if (!row) return null;
  const [comTags] = await anexarEtiquetasEEntregas(user.academiaId, [row]);
  const entregas = await db.select().from(schema.clienteEntregas)
    .where(and(
      eq(schema.clienteEntregas.academiaId, user.academiaId),
      eq(schema.clienteEntregas.clienteId, clienteId),
    ));
  const ordem = new Map(ENTREGAS.map((t, i) => [t, i]));
  entregas.sort((a, b) => (ordem.get(a.tipo) ?? 99) - (ordem.get(b.tipo) ?? 99));
  return { ...comTags, entregas };
}

/** Responsável/personal válido: treinador ativo do mesmo tenant. */
async function treinadorDoTenant(academiaId: string, userId: string | null | undefined) {
  if (!userId) return null;
  const [row] = await db.select({ id: schema.users.id }).from(schema.users)
    .where(and(
      eq(schema.users.id, userId),
      eq(schema.users.academiaId, academiaId),
      or(eq(schema.users.role, 'personal'), eq(schema.users.role, 'admin')),
    )).limit(1);
  if (!row) throw new Error('Responsável não é treinador desta academia');
  return row.id;
}

async function alunoDoTenant(academiaId: string, userId: string | null | undefined) {
  if (!userId) return null;
  const [row] = await db.select({ id: schema.users.id }).from(schema.users)
    .where(and(
      eq(schema.users.id, userId),
      eq(schema.users.academiaId, academiaId),
      eq(schema.users.role, 'aluno'),
    )).limit(1);
  if (!row) throw new Error('Aluno vinculado não pertence a esta academia');
  return row.id;
}

async function garantirEtiquetas(academiaId: string, nomes: string[]) {
  const ids: string[] = [];
  for (const nomeBruto of nomes) {
    const nome = nomeBruto.trim().slice(0, 80);
    if (!nome) continue;
    const [existente] = await db.select().from(schema.etiquetas)
      .where(and(eq(schema.etiquetas.academiaId, academiaId), eq(schema.etiquetas.nome, nome)))
      .limit(1);
    if (existente) { ids.push(existente.id); continue; }
    const [nova] = await db.insert(schema.etiquetas)
      .values({ academiaId, nome })
      .onConflictDoNothing()
      .returning();
    if (nova) ids.push(nova.id);
  }
  return ids;
}

async function sincronizarEtiquetas(academiaId: string, clienteId: string, etiquetaIds: string[]) {
  const validas = etiquetaIds.length
    ? await db.select({ id: schema.etiquetas.id }).from(schema.etiquetas)
        .where(and(eq(schema.etiquetas.academiaId, academiaId), inArray(schema.etiquetas.id, etiquetaIds)))
    : [];
  await db.delete(schema.clienteEtiquetas)
    .where(and(
      eq(schema.clienteEtiquetas.academiaId, academiaId),
      eq(schema.clienteEtiquetas.clienteId, clienteId),
    ));
  if (validas.length) {
    await db.insert(schema.clienteEtiquetas)
      .values(validas.map((e) => ({ academiaId, clienteId, etiquetaId: e.id })))
      .onConflictDoNothing();
  }
}

export interface CriarClienteInput extends ClienteInput {
  personalId?: string | null;
  userId?: string | null;
  etapaResponsavelId?: string | null;
  etapaPrazo?: string | null;
  etiquetaIds?: string[];
}

export async function criarCliente(user: CrmUser, input: CriarClienteInput) {
  const personalId = await treinadorDoTenant(
    user.academiaId,
    input.personalId ?? (user.role === 'personal' ? user.id : null),
  );
  const etapaResponsavelId = await treinadorDoTenant(user.academiaId, input.etapaResponsavelId ?? personalId);
  const userId = await alunoDoTenant(user.academiaId, input.userId);
  const [cliente] = await db.insert(schema.clientes).values({
    academiaId: user.academiaId,
    userId,
    personalId,
    nome: input.nome,
    email: input.email,
    telefone: input.telefone,
    dataNascimento: input.dataNascimento,
    sexo: input.sexo,
    alturaCm: input.alturaCm,
    fotoUrl: input.fotoUrl,
    observacoes: input.observacoes,
    etapa: input.etapa,
    etapaResponsavelId,
    etapaPrazo: input.etapaPrazo || null,
  }).returning();
  // Checklist de entregas nasce completo (anamnese, treino, dieta, avaliação, feedback).
  await db.insert(schema.clienteEntregas).values(
    ENTREGAS.map((tipo) => ({
      academiaId: user.academiaId,
      clienteId: cliente.id,
      tipo,
      responsavelId: etapaResponsavelId,
    })),
  ).onConflictDoNothing();
  const porNome = input.etiquetas.length ? await garantirEtiquetas(user.academiaId, input.etiquetas) : [];
  await sincronizarEtiquetas(user.academiaId, cliente.id, [...(input.etiquetaIds ?? []), ...porNome]);
  return getCliente(user, cliente.id);
}

export async function atualizarCliente(
  user: CrmUser,
  clienteId: string,
  input: CriarClienteInput,
) {
  const atual = await getCliente(user, clienteId);
  if (!atual) return null;
  const personalId = await treinadorDoTenant(user.academiaId, input.personalId);
  const etapaResponsavelId = await treinadorDoTenant(user.academiaId, input.etapaResponsavelId);
  const userId = await alunoDoTenant(user.academiaId, input.userId);
  await db.update(schema.clientes).set({
    userId,
    personalId,
    nome: input.nome,
    email: input.email,
    telefone: input.telefone,
    dataNascimento: input.dataNascimento,
    sexo: input.sexo,
    alturaCm: input.alturaCm,
    fotoUrl: input.fotoUrl,
    observacoes: input.observacoes,
    etapa: input.etapa,
    etapaResponsavelId,
    etapaPrazo: input.etapaPrazo || null,
    updatedAt: dsql`now()`,
  }).where(and(eq(schema.clientes.id, clienteId), eq(schema.clientes.academiaId, user.academiaId)));
  if (input.etiquetaIds) {
    await sincronizarEtiquetas(user.academiaId, clienteId, input.etiquetaIds);
  }
  return getCliente(user, clienteId);
}

export async function excluirCliente(user: CrmUser, clienteId: string) {
  const atual = await getCliente(user, clienteId);
  if (!atual) return false;
  await db.delete(schema.clientes)
    .where(and(eq(schema.clientes.id, clienteId), eq(schema.clientes.academiaId, user.academiaId)));
  return true;
}

export async function atualizarEtapa(
  user: CrmUser,
  clienteId: string,
  input: { etapa: Etapa; responsavelId?: string | null; prazo?: string | null },
) {
  const atual = await getCliente(user, clienteId);
  if (!atual) return null;
  const responsavelId = await treinadorDoTenant(user.academiaId, input.responsavelId);
  await db.update(schema.clientes).set({
    etapa: input.etapa,
    etapaResponsavelId: responsavelId,
    etapaPrazo: input.prazo || null,
    updatedAt: dsql`now()`,
  }).where(and(eq(schema.clientes.id, clienteId), eq(schema.clientes.academiaId, user.academiaId)));
  return getCliente(user, clienteId);
}

export async function atualizarEntrega(
  user: CrmUser,
  clienteId: string,
  input: {
    tipo: EntregaTipo;
    concluida?: boolean;
    prazo?: string | null;
    responsavelId?: string | null;
    observacoes?: string | null;
  },
) {
  const atual = await getCliente(user, clienteId);
  if (!atual) return null;
  const responsavelId = input.responsavelId === undefined
    ? undefined
    : await treinadorDoTenant(user.academiaId, input.responsavelId);
  const [entrega] = await db.insert(schema.clienteEntregas).values({
    academiaId: user.academiaId,
    clienteId,
    tipo: input.tipo,
    concluida: input.concluida ?? false,
    concluidaEm: input.concluida ? new Date() : null,
    prazo: input.prazo || null,
    responsavelId: responsavelId ?? null,
    observacoes: input.observacoes || null,
  }).onConflictDoUpdate({
    target: [schema.clienteEntregas.clienteId, schema.clienteEntregas.tipo],
    set: {
      ...(input.concluida !== undefined
        ? { concluida: input.concluida, concluidaEm: input.concluida ? new Date() : null }
        : {}),
      ...(input.prazo !== undefined ? { prazo: input.prazo || null } : {}),
      ...(responsavelId !== undefined ? { responsavelId } : {}),
      ...(input.observacoes !== undefined ? { observacoes: input.observacoes || null } : {}),
      updatedAt: dsql`now()`,
    },
  }).returning();
  return entrega;
}

// ------------------------------------------------------------------ etiquetas

export async function criarEtiqueta(academiaId: string, nome: string, cor?: string | null) {
  const limpo = nome.trim().slice(0, 80);
  if (limpo.length < 1) throw new Error('Nome da etiqueta obrigatório');
  const [row] = await db.insert(schema.etiquetas)
    .values({ academiaId, nome: limpo, cor: cor?.trim() || null })
    .onConflictDoNothing()
    .returning();
  if (row) return row;
  const [existente] = await db.select().from(schema.etiquetas)
    .where(and(eq(schema.etiquetas.academiaId, academiaId), eq(schema.etiquetas.nome, limpo)))
    .limit(1);
  return existente;
}

export async function atualizarEtiqueta(
  academiaId: string,
  etiquetaId: string,
  input: { nome: string; cor?: string | null },
) {
  const [row] = await db.update(schema.etiquetas)
    .set({ nome: input.nome.trim().slice(0, 80), cor: input.cor?.trim() || null })
    .where(and(eq(schema.etiquetas.id, etiquetaId), eq(schema.etiquetas.academiaId, academiaId)))
    .returning();
  return row ?? null;
}

export async function excluirEtiqueta(academiaId: string, etiquetaId: string) {
  const rows = await db.delete(schema.etiquetas)
    .where(and(eq(schema.etiquetas.id, etiquetaId), eq(schema.etiquetas.academiaId, academiaId)))
    .returning();
  return rows.length > 0;
}

export async function vincularEtiqueta(user: CrmUser, clienteId: string, etiquetaId: string) {
  const cliente = await getCliente(user, clienteId);
  if (!cliente) return null;
  const [etiqueta] = await db.select().from(schema.etiquetas)
    .where(and(eq(schema.etiquetas.id, etiquetaId), eq(schema.etiquetas.academiaId, user.academiaId)))
    .limit(1);
  if (!etiqueta) throw new Error('Etiqueta não pertence a esta academia');
  await db.insert(schema.clienteEtiquetas)
    .values({ academiaId: user.academiaId, clienteId, etiquetaId })
    .onConflictDoNothing();
  return getCliente(user, clienteId);
}

export async function desvincularEtiqueta(user: CrmUser, clienteId: string, etiquetaId: string) {
  const cliente = await getCliente(user, clienteId);
  if (!cliente) return null;
  await db.delete(schema.clienteEtiquetas).where(and(
    eq(schema.clienteEtiquetas.academiaId, user.academiaId),
    eq(schema.clienteEtiquetas.clienteId, clienteId),
    eq(schema.clienteEtiquetas.etiquetaId, etiquetaId),
  ));
  return getCliente(user, clienteId);
}

// ------------------------------------------------------------------ importar

export async function importarClientesCsv(user: CrmUser, textoCsv: string) {
  const { validas, rejeitadas, erroCabecalho } = lerCsvImportacao(textoCsv);
  if (erroCabecalho) {
    return { importados: 0, rejeitados: [] as LinhaRejeitada[], erroCabecalho };
  }
  const existentes = await db.select({ email: schema.clientes.email }).from(schema.clientes)
    .where(eq(schema.clientes.academiaId, user.academiaId));
  const emailsExistentes = new Set(existentes.map((e) => e.email).filter(Boolean));
  let importados = 0;
  const todasRejeitadas: LinhaRejeitada[] = [...rejeitadas];
  for (const { linha, dados } of validas) {
    if (dados.email && emailsExistentes.has(dados.email)) {
      todasRejeitadas.push({ linha, motivos: [`e-mail já cadastrado nesta academia: ${dados.email}`] });
      continue;
    }
    try {
      await criarCliente(user, dados);
      if (dados.email) emailsExistentes.add(dados.email);
      importados++;
    } catch (e) {
      todasRejeitadas.push({
        linha,
        motivos: [e instanceof Error ? e.message : 'erro ao importar linha'],
      });
    }
  }
  todasRejeitadas.sort((a, b) => a.linha - b.linha);
  return { importados, rejeitados: todasRejeitadas, erroCabecalho: null };
}
