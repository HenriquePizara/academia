// Fase B (WebDiet) — acesso ao banco do editor de dieta, cálculo
// energético, receitas, favoritos e ações de treino (duplicar/ativar/
// modelo). Toda query filtra por academiaId; alimento global tem
// academiaId NULL e é só leitura. Aluno não usa estas ações (só lê a
// dieta/treino ativos via prescricao-queries/queries).
import { and, asc, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { db, schema } from '../db/client';
import {
  inteiroNaFaixa, numeroNaFaixa, parseData, parseHorario, textoLimpo,
} from './prescricao';
import { clienteVisivel, type PrescricaoUser } from './prescricao-queries';
import {
  calcularMeta, combinaBusca, idadeDe, macrosPorGramas, somarMacrosFibra,
  substitutosEquivalentes, EQUACOES, OBJETIVOS,
  type Equacao, type FavoritoTipo, type Objetivo, type SexoCalculo,
} from './nutricao';

export type NutricaoUser = PrescricaoUser;
type Dados = Record<string, unknown>;

function obrigatorio<T>(valor: T | null | undefined, mensagem: string): T {
  if (valor === null || valor === undefined) throw new Error(mensagem);
  return valor;
}
function exigirTreinador(user: NutricaoUser) {
  if (user.role === 'aluno') throw new Error('Aluno não altera a prescrição');
}

/** Alimentos visíveis: base global (NULL) + próprios do tenant, ativos. */
export async function listarAlimentos(user: NutricaoUser) {
  return db.select().from(schema.alimentos)
    .where(and(
      or(eq(schema.alimentos.academiaId, user.academiaId), isNull(schema.alimentos.academiaId)),
      eq(schema.alimentos.ativo, true),
    ))
    .orderBy(asc(schema.alimentos.nome));
}

/** Autocomplete: busca sem acento na base global + tenant, com macros. */
export async function buscarAlimentos(user: NutricaoUser, termo: string, limite = 20) {
  const todos = await listarAlimentos(user);
  const achados = todos.filter((a) => combinaBusca(a.nome, termo));
  // Próprios do tenant primeiro, depois os de nome mais curto (mais exatos).
  achados.sort((a, b) =>
    Number(b.academiaId !== null) - Number(a.academiaId !== null)
    || a.nome.length - b.nome.length);
  return achados.slice(0, limite).map((a) => ({
    id: a.id, nome: a.nome, categoria: a.categoria,
    fonte: a.academiaId === null ? (a.fonte ?? 'Base brasileira') : 'Alimento da academia',
    proprio: a.academiaId !== null,
    porcao: a.porcao, porcaoGramas: a.porcaoGramas,
    medidaCaseira: a.medidaCaseira, medidaCaseiraGramas: a.medidaCaseiraGramas,
    kcal: Number(a.kcal), proteinaG: Number(a.proteinaG), carboG: Number(a.carboG),
    gorduraG: Number(a.gorduraG), fibraG: Number(a.fibraG),
  }));
}

async function alimentoVisivel(user: NutricaoUser, alimentoId: string) {
  const [row] = await db.select().from(schema.alimentos)
    .where(and(
      eq(schema.alimentos.id, alimentoId),
      or(eq(schema.alimentos.academiaId, user.academiaId), isNull(schema.alimentos.academiaId)),
    )).limit(1);
  return row ?? null;
}

/** Equivalentes de um alimento para uma quantidade em gramas. */
export async function equivalentesDoAlimento(
  user: NutricaoUser, alimentoId: string, gramas: number,
) {
  const original = await alimentoVisivel(user, alimentoId);
  if (!original) return null;
  const todos = await listarAlimentos(user);
  return substitutosEquivalentes(original, gramas, todos);
}

interface ItemEditor {
  alimentoId: string;
  gramas: number;
  medidaCaseira: string | null;
  substitutos: unknown;
  observacoes: string | null;
}
interface RefeicaoEditor {
  nome: string;
  horario: string | null;
  observacoes: string | null;
  itens: ItemEditor[];
}

function parseEditor(d: Dados): RefeicaoEditor[] {
  const refeicoes = Array.isArray(d.refeicoes) ? d.refeicoes : null;
  if (!refeicoes || refeicoes.length === 0 || refeicoes.length > 12) {
    throw new Error('A dieta precisa de 1 a 12 refeições');
  }
  return refeicoes.map((r: any) => {
    const itensBrutos = Array.isArray(r?.itens) ? r.itens : [];
    if (itensBrutos.length > 40) throw new Error('Refeição com itens demais (máx. 40)');
    return {
      nome: obrigatorio(textoLimpo(r?.nome, 120), 'Nome da refeição é obrigatório'),
      horario: parseHorario(r?.horario),
      observacoes: textoLimpo(r?.observacoes, 1000),
      itens: itensBrutos.map((i: any) => ({
        alimentoId: obrigatorio(textoLimpo(i?.alimentoId, 64), 'Item sem alimento'),
        gramas: obrigatorio(
          inteiroNaFaixa(i?.gramas, 1, 2000), 'Quantidade em gramas inválida (1 a 2000)'),
        medidaCaseira: textoLimpo(i?.medidaCaseira, 80),
        substitutos: Array.isArray(i?.substitutos) ? i.substitutos.slice(0, 8) : null,
        observacoes: textoLimpo(i?.observacoes, 500),
      })),
    };
  });
}

/**
 * Salva a dieta inteira de uma vez (editor): meta + refeições ordenáveis
 * + itens em gramas/substitutos, em transação. Cria plano novo quando
 * planoId não vem; senão substitui refeições/itens do plano do cliente.
 */
export async function salvarDietaCompleta(
  user: NutricaoUser, clienteId: string, d: Dados,
) {
  exigirTreinador(user);
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const refeicoes = parseEditor(d);
  const alimentoIds = [...new Set(refeicoes.flatMap((r) => r.itens.map((i) => i.alimentoId)))];
  if (alimentoIds.length) {
    const achados = await db.select({ id: schema.alimentos.id }).from(schema.alimentos)
      .where(and(
        inArray(schema.alimentos.id, alimentoIds),
        or(eq(schema.alimentos.academiaId, user.academiaId), isNull(schema.alimentos.academiaId)),
      ));
    if (achados.length !== alimentoIds.length) {
      throw new Error('Alimento fora da base da academia');
    }
  }
  const meta = {
    titulo: obrigatorio(textoLimpo(d.titulo, 160), 'Título da dieta é obrigatório'),
    objetivo: textoLimpo(d.objetivo, 160),
    kcalMeta: inteiroNaFaixa(d.kcalMeta, 500, 10000),
    proteinaMetaG: inteiroNaFaixa(d.proteinaMetaG, 0, 1000),
    carboMetaG: inteiroNaFaixa(d.carboMetaG, 0, 1500),
    gorduraMetaG: inteiroNaFaixa(d.gorduraMetaG, 0, 500),
    fibraMetaG: inteiroNaFaixa(d.fibraMetaG, 0, 200),
    inicio: parseData(d.inicio), fim: parseData(d.fim),
    observacoes: textoLimpo(d.observacoes, 2000),
  };
  const planoIdBruto = textoLimpo(d.planoId, 64);

  return db.transaction(async (tx) => {
    let planoId: string;
    if (planoIdBruto) {
      const [atualizado] = await tx.update(schema.planosAlimentares)
        .set({ ...meta, updatedAt: new Date() })
        .where(and(
          eq(schema.planosAlimentares.id, planoIdBruto),
          eq(schema.planosAlimentares.academiaId, user.academiaId),
          eq(schema.planosAlimentares.clienteId, clienteId),
        )).returning({ id: schema.planosAlimentares.id });
      if (!atualizado) throw new Error('Dieta não pertence a este cliente');
      planoId = atualizado.id;
      await tx.delete(schema.refeicoes).where(and(
        eq(schema.refeicoes.planoId, planoId),
        eq(schema.refeicoes.academiaId, user.academiaId),
      ));
    } else {
      // Dieta nova nasce inativa se já existe ativa (ativar é ação explícita).
      const [ativa] = await tx.select({ id: schema.planosAlimentares.id })
        .from(schema.planosAlimentares)
        .where(and(
          eq(schema.planosAlimentares.academiaId, user.academiaId),
          eq(schema.planosAlimentares.clienteId, clienteId),
          eq(schema.planosAlimentares.ativo, true),
        )).limit(1);
      const [novo] = await tx.insert(schema.planosAlimentares).values({
        academiaId: user.academiaId, clienteId, autorId: user.id,
        ...meta, ativo: !ativa,
      }).returning({ id: schema.planosAlimentares.id });
      planoId = novo.id;
    }
    let totalItens = 0;
    for (const [ordem, ref] of refeicoes.entries()) {
      const [novaRef] = await tx.insert(schema.refeicoes).values({
        academiaId: user.academiaId, planoId, nome: ref.nome,
        horario: ref.horario, ordem, observacoes: ref.observacoes,
      }).returning({ id: schema.refeicoes.id });
      if (ref.itens.length) {
        await tx.insert(schema.refeicaoAlimentos).values(ref.itens.map((i, idx) => ({
          academiaId: user.academiaId, refeicaoId: novaRef.id,
          alimentoId: i.alimentoId, gramas: i.gramas,
          quantidade: String(i.gramas / 100),
          medidaCaseira: i.medidaCaseira, substitutos: i.substitutos,
          ordem: idx, observacoes: i.observacoes,
        })));
        totalItens += ref.itens.length;
      }
    }
    return { planoId, refeicoes: refeicoes.length, itens: totalItens };
  });
}

async function planoDoCliente(user: NutricaoUser, clienteId: string, planoId: string) {
  const [row] = await db.select().from(schema.planosAlimentares)
    .where(and(
      eq(schema.planosAlimentares.id, planoId),
      eq(schema.planosAlimentares.academiaId, user.academiaId),
      eq(schema.planosAlimentares.clienteId, clienteId),
    )).limit(1);
  return row ?? null;
}

/** Ativa a dieta no app do aluno (única ativa por cliente) ou inativa. */
export async function definirDietaAtiva(
  user: NutricaoUser, clienteId: string, planoId: string, ativo: boolean,
) {
  exigirTreinador(user);
  if (!(await clienteVisivel(user, clienteId))) return null;
  const plano = await planoDoCliente(user, clienteId, planoId);
  if (!plano) return null;
  return db.transaction(async (tx) => {
    if (ativo) {
      await tx.update(schema.planosAlimentares)
        .set({ ativo: false, updatedAt: new Date() })
        .where(and(
          eq(schema.planosAlimentares.academiaId, user.academiaId),
          eq(schema.planosAlimentares.clienteId, clienteId),
          ne(schema.planosAlimentares.id, planoId),
        ));
    }
    const [row] = await tx.update(schema.planosAlimentares)
      .set({ ativo, updatedAt: new Date() })
      .where(eq(schema.planosAlimentares.id, planoId))
      .returning();
    return row;
  });
}

/** Duplica a dieta (refeições/itens/substitutos) como cópia inativa. */
export async function duplicarDieta(user: NutricaoUser, clienteId: string, planoId: string) {
  exigirTreinador(user);
  if (!(await clienteVisivel(user, clienteId))) return null;
  const plano = await planoDoCliente(user, clienteId, planoId);
  if (!plano) return null;
  const refs = await db.select().from(schema.refeicoes)
    .where(and(eq(schema.refeicoes.planoId, planoId),
      eq(schema.refeicoes.academiaId, user.academiaId)))
    .orderBy(asc(schema.refeicoes.ordem));
  const itens = refs.length
    ? await db.select().from(schema.refeicaoAlimentos)
        .where(and(eq(schema.refeicaoAlimentos.academiaId, user.academiaId),
          inArray(schema.refeicaoAlimentos.refeicaoId, refs.map((r) => r.id))))
        .orderBy(asc(schema.refeicaoAlimentos.ordem))
    : [];
  return db.transaction(async (tx) => {
    const [copia] = await tx.insert(schema.planosAlimentares).values({
      academiaId: user.academiaId, clienteId, autorId: user.id,
      titulo: `${plano.titulo} (cópia)`.slice(0, 160),
      objetivo: plano.objetivo, kcalMeta: plano.kcalMeta,
      proteinaMetaG: plano.proteinaMetaG, carboMetaG: plano.carboMetaG,
      gorduraMetaG: plano.gorduraMetaG, fibraMetaG: plano.fibraMetaG,
      inicio: plano.inicio, fim: plano.fim, ativo: false,
      observacoes: plano.observacoes,
    }).returning();
    for (const ref of refs) {
      const [novaRef] = await tx.insert(schema.refeicoes).values({
        academiaId: user.academiaId, planoId: copia.id, nome: ref.nome,
        horario: ref.horario, ordem: ref.ordem, observacoes: ref.observacoes,
      }).returning({ id: schema.refeicoes.id });
      const meus = itens.filter((i) => i.refeicaoId === ref.id);
      if (meus.length) {
        await tx.insert(schema.refeicaoAlimentos).values(meus.map((i) => ({
          academiaId: user.academiaId, refeicaoId: novaRef.id,
          alimentoId: i.alimentoId, quantidade: i.quantidade, gramas: i.gramas,
          medidaCaseira: i.medidaCaseira, substitutos: i.substitutos,
          ordem: i.ordem, observacoes: i.observacoes,
        })));
      }
    }
    return copia;
  });
}

/** Salva a dieta como modelo reutilizável (favoritável na biblioteca). */
export async function salvarDietaComoModelo(
  user: NutricaoUser, clienteId: string, planoId: string, favorito = false,
) {
  exigirTreinador(user);
  if (!(await clienteVisivel(user, clienteId))) return null;
  const plano = await planoDoCliente(user, clienteId, planoId);
  if (!plano) return null;
  const refs = await db.select().from(schema.refeicoes)
    .where(and(eq(schema.refeicoes.planoId, planoId),
      eq(schema.refeicoes.academiaId, user.academiaId)))
    .orderBy(asc(schema.refeicoes.ordem));
  const itens = refs.length
    ? await db.select().from(schema.refeicaoAlimentos)
        .where(and(eq(schema.refeicaoAlimentos.academiaId, user.academiaId),
          inArray(schema.refeicaoAlimentos.refeicaoId, refs.map((r) => r.id))))
        .orderBy(asc(schema.refeicaoAlimentos.ordem))
    : [];
  return db.transaction(async (tx) => {
    const [modelo] = await tx.insert(schema.modelos).values({
      academiaId: user.academiaId, autorId: user.id, tipo: 'DIETA',
      titulo: plano.titulo, objetivo: plano.objetivo, kcalMeta: plano.kcalMeta,
      proteinaMetaG: plano.proteinaMetaG, carboMetaG: plano.carboMetaG,
      gorduraMetaG: plano.gorduraMetaG, fibraMetaG: plano.fibraMetaG,
      favorito, observacoes: plano.observacoes,
    }).returning();
    for (const ref of refs) {
      const [novaRef] = await tx.insert(schema.modeloRefeicoes).values({
        academiaId: user.academiaId, modeloId: modelo.id, nome: ref.nome,
        horario: ref.horario, ordem: ref.ordem, observacoes: ref.observacoes,
      }).returning({ id: schema.modeloRefeicoes.id });
      const meus = itens.filter((i) => i.refeicaoId === ref.id);
      if (meus.length) {
        await tx.insert(schema.modeloRefeicaoAlimentos).values(meus.map((i) => ({
          academiaId: user.academiaId, refeicaoId: novaRef.id,
          alimentoId: i.alimentoId, quantidade: i.quantidade, gramas: i.gramas,
          medidaCaseira: i.medidaCaseira, substitutos: i.substitutos,
          ordem: i.ordem, observacoes: i.observacoes,
        })));
      }
    }
    return modelo;
  });
}

/**
 * Cálculo energético ligado à avaliação: usa peso/altura da avaliação
 * mais recente (ou valores informados), idade do cadastro e sexo do
 * cliente. Grava o cálculo e, se pedido, alimenta a meta da dieta ativa
 * (ou da dieta informada).
 */
export async function criarCalculoEnergetico(
  user: NutricaoUser, clienteId: string, d: Dados,
) {
  exigirTreinador(user);
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const [avaliacao] = await db.select().from(schema.avaliacoesFisicas)
    .where(and(eq(schema.avaliacoesFisicas.academiaId, user.academiaId),
      eq(schema.avaliacoesFisicas.clienteId, clienteId)))
    .orderBy(desc(schema.avaliacoesFisicas.data)).limit(1);

  const sexoBruto = textoLimpo(d.sexo, 12) ?? cliente.sexo;
  if (sexoBruto !== 'MASCULINO' && sexoBruto !== 'FEMININO') {
    throw new Error('Informe o sexo do cliente para calcular a TMB');
  }
  const sexo = sexoBruto as SexoCalculo;
  const pesoKg = obrigatorio(
    numeroNaFaixa(d.pesoKg ?? avaliacao?.pesoKg, 30, 300),
    'Peso é obrigatório (registre uma avaliação ou informe o peso)');
  const alturaCm = obrigatorio(
    inteiroNaFaixa(d.alturaCm ?? avaliacao?.alturaCm ?? cliente.alturaCm, 100, 230),
    'Altura é obrigatória (cadastro ou avaliação)');
  const idade = obrigatorio(
    inteiroNaFaixa(d.idade ?? idadeDe(cliente.dataNascimento), 10, 100),
    'Idade é obrigatória (data de nascimento no cadastro ou idade informada)');
  const equacao: Equacao = (EQUACOES as readonly string[]).includes(String(d.equacao))
    ? (d.equacao as Equacao) : 'MIFFLIN';
  const objetivo: Objetivo = (OBJETIVOS as readonly string[]).includes(String(d.objetivo))
    ? (d.objetivo as Objetivo) : 'MANUTENCAO';
  const fatorAtividade = obrigatorio(
    numeroNaFaixa(d.fatorAtividade ?? 1.55, 1.0, 2.5), 'Fator de atividade inválido');
  const meta = calcularMeta({
    equacao, sexo, pesoKg, alturaCm, idade, fatorAtividade, objetivo,
    ajusteKcal: inteiroNaFaixa(d.ajusteKcal, -1500, 1500),
    proteinaGkg: numeroNaFaixa(d.proteinaGkg, 0.5, 4),
    gorduraGkg: numeroNaFaixa(d.gorduraGkg, 0.3, 2),
  });

  const [calculo] = await db.insert(schema.calculosEnergeticos).values({
    academiaId: user.academiaId, clienteId, autorId: user.id,
    avaliacaoId: avaliacao?.id ?? null,
    equacao, sexo, idade, pesoKg: String(pesoKg), alturaCm,
    fatorAtividade: String(fatorAtividade), objetivo,
    ajusteKcal: meta.metaKcal - meta.gastoTotalKcal,
    tmbKcal: meta.tmbKcal, gastoTotalKcal: meta.gastoTotalKcal,
    metaKcal: meta.metaKcal, proteinaG: meta.proteinaG, carboG: meta.carboG,
    gorduraG: meta.gorduraG, fibraG: meta.fibraG,
    proteinaGkg: String(meta.proteinaGkg), gorduraGkg: String(meta.gorduraGkg),
    observacoes: textoLimpo(d.observacoes, 1000),
  }).returning();

  let dietaAtualizada: string | null = null;
  if (d.aplicarNaDieta === true) {
    const planoId = textoLimpo(d.planoId, 64);
    const alvo = planoId
      ? await planoDoCliente(user, clienteId, planoId)
      : (await db.select().from(schema.planosAlimentares)
          .where(and(eq(schema.planosAlimentares.academiaId, user.academiaId),
            eq(schema.planosAlimentares.clienteId, clienteId),
            eq(schema.planosAlimentares.ativo, true)))
          .orderBy(desc(schema.planosAlimentares.createdAt)).limit(1))[0] ?? null;
    if (alvo) {
      await db.update(schema.planosAlimentares).set({
        kcalMeta: meta.metaKcal, proteinaMetaG: meta.proteinaG,
        carboMetaG: meta.carboG, gorduraMetaG: meta.gorduraG,
        fibraMetaG: meta.fibraG, updatedAt: new Date(),
      }).where(eq(schema.planosAlimentares.id, alvo.id));
      dietaAtualizada = alvo.id;
    }
  }
  return { calculo, meta, dietaAtualizada };
}

export async function listarCalculos(user: NutricaoUser, clienteId: string) {
  if (!(await clienteVisivel(user, clienteId))) return null;
  return db.select().from(schema.calculosEnergeticos)
    .where(and(eq(schema.calculosEnergeticos.academiaId, user.academiaId),
      eq(schema.calculosEnergeticos.clienteId, clienteId)))
    .orderBy(desc(schema.calculosEnergeticos.createdAt));
}

/** Alterna favorito polimórfico do usuário (dieta/treino/modelo/...). */
export async function alternarFavorito(
  user: NutricaoUser, tipo: FavoritoTipo, referenciaId: string,
) {
  exigirTreinador(user);
  const apagados = await db.delete(schema.favoritos)
    .where(and(eq(schema.favoritos.userId, user.id),
      eq(schema.favoritos.tipo, tipo),
      eq(schema.favoritos.referenciaId, referenciaId)))
    .returning({ id: schema.favoritos.id });
  if (apagados.length) return { favorito: false };
  await db.insert(schema.favoritos).values({
    academiaId: user.academiaId, userId: user.id, tipo, referenciaId,
  });
  return { favorito: true };
}

export async function listarFavoritos(user: NutricaoUser) {
  return db.select().from(schema.favoritos)
    .where(and(eq(schema.favoritos.academiaId, user.academiaId),
      eq(schema.favoritos.userId, user.id)))
    .orderBy(desc(schema.favoritos.createdAt));
}

/** Receitas do tenant com ingredientes e macros por porção. */
export async function listarReceitas(user: NutricaoUser) {
  const receitas = await db.select().from(schema.receitas)
    .where(and(eq(schema.receitas.academiaId, user.academiaId),
      eq(schema.receitas.ativo, true)))
    .orderBy(desc(schema.receitas.favorito), asc(schema.receitas.titulo));
  if (!receitas.length) return [];
  const ingredientes = await db.select().from(schema.receitaIngredientes)
    .where(and(eq(schema.receitaIngredientes.academiaId, user.academiaId),
      inArray(schema.receitaIngredientes.receitaId, receitas.map((r) => r.id))))
    .orderBy(asc(schema.receitaIngredientes.ordem));
  const alimentos = await listarAlimentos(user);
  const porId = new Map(alimentos.map((a) => [a.id, a]));
  return receitas.map((r) => {
    const ings = ingredientes.filter((i) => i.receitaId === r.id).map((i) => {
      const alimento = porId.get(i.alimentoId);
      return {
        ...i, alimentoNome: alimento?.nome ?? 'Alimento removido',
        macros: alimento ? macrosPorGramas(alimento, i.gramas) : null,
      };
    });
    const total = somarMacrosFibra(ings.map((i) => i.macros).filter(Boolean) as any[]);
    const porPorcao = Object.fromEntries(
      Object.entries(total).map(([k, v]) => [k, Math.round((v / Math.max(1, r.porcoes)) * 10) / 10]));
    return { ...r, ingredientes: ings, macrosTotal: total, macrosPorPorcao: porPorcao };
  });
}

export async function criarReceita(user: NutricaoUser, d: Dados) {
  exigirTreinador(user);
  const titulo = obrigatorio(textoLimpo(d.titulo, 160), 'Título da receita é obrigatório');
  const brutos = Array.isArray(d.ingredientes) ? d.ingredientes : [];
  if (!brutos.length || brutos.length > 40) {
    throw new Error('Receita precisa de 1 a 40 ingredientes');
  }
  const ingredientes = brutos.map((i: any) => ({
    alimentoId: obrigatorio(textoLimpo(i?.alimentoId, 64), 'Ingrediente sem alimento'),
    gramas: obrigatorio(inteiroNaFaixa(i?.gramas, 1, 2000), 'Gramas do ingrediente inválidas'),
    medidaCaseira: textoLimpo(i?.medidaCaseira, 80),
  }));
  for (const i of ingredientes) {
    if (!(await alimentoVisivel(user, i.alimentoId))) {
      throw new Error('Ingrediente fora da base da academia');
    }
  }
  return db.transaction(async (tx) => {
    const [receita] = await tx.insert(schema.receitas).values({
      academiaId: user.academiaId, autorId: user.id, titulo,
      descricao: textoLimpo(d.descricao, 1000),
      modoPreparo: textoLimpo(d.modoPreparo, 5000),
      porcoes: inteiroNaFaixa(d.porcoes, 1, 50) ?? 1,
      favorito: d.favorito === true,
    }).returning();
    await tx.insert(schema.receitaIngredientes).values(ingredientes.map((i, idx) => ({
      academiaId: user.academiaId, receitaId: receita.id, ...i, ordem: idx,
    })));
    return receita;
  });
}

// --- Treino no mesmo padrão -------------------------------------------

async function treinoDoTenant(user: NutricaoUser, treinoId: string) {
  const [row] = await db.select().from(schema.treinos)
    .where(and(eq(schema.treinos.id, treinoId),
      eq(schema.treinos.academiaId, user.academiaId))).limit(1);
  if (!row) return null;
  // Personal só mexe no treino que ele prescreveu; admin, em qualquer um.
  if (user.role === 'personal' && row.personalId !== user.id) return null;
  return row;
}

/** Ativa o treino (único ativo por aluno) ou inativa; fase/dia opcionais. */
export async function definirTreinoAtivo(
  user: NutricaoUser, treinoId: string, ativo: boolean, d: Dados = {},
) {
  exigirTreinador(user);
  const treino = await treinoDoTenant(user, treinoId);
  if (!treino) return null;
  return db.transaction(async (tx) => {
    if (ativo) {
      await tx.update(schema.treinos)
        .set({ ativo: false, updatedAt: new Date() })
        .where(and(eq(schema.treinos.academiaId, user.academiaId),
          eq(schema.treinos.alunoId, treino.alunoId),
          ne(schema.treinos.id, treinoId)));
    }
    const [row] = await tx.update(schema.treinos).set({
      ativo,
      fase: textoLimpo(d.fase, 60) ?? treino.fase,
      diaSemana: textoLimpo(d.diaSemana, 30) ?? treino.diaSemana,
      updatedAt: new Date(),
    }).where(eq(schema.treinos.id, treinoId)).returning();
    return row;
  });
}

/** Duplica o treino (exercícios inclusos) como cópia inativa. */
export async function duplicarTreino(user: NutricaoUser, treinoId: string) {
  exigirTreinador(user);
  const treino = await treinoDoTenant(user, treinoId);
  if (!treino) return null;
  const itens = await db.select().from(schema.treinoExercicios)
    .where(eq(schema.treinoExercicios.treinoId, treinoId))
    .orderBy(asc(schema.treinoExercicios.ordem));
  return db.transaction(async (tx) => {
    const [copia] = await tx.insert(schema.treinos).values({
      academiaId: user.academiaId,
      nome: `${treino.nome} (cópia)`.slice(0, 255),
      personalId: treino.personalId, alunoId: treino.alunoId,
      observacoes: treino.observacoes, ativo: false,
      fase: treino.fase, diaSemana: treino.diaSemana,
    }).returning();
    if (itens.length) {
      await tx.insert(schema.treinoExercicios).values(itens.map((i) => ({
        treinoId: copia.id, exercicioId: i.exercicioId, series: i.series,
        repeticoes: i.repeticoes, carga: i.carga,
        descansoSegundos: i.descansoSegundos, ordem: i.ordem,
      })));
    }
    return copia;
  });
}

/** Salva o treino como modelo reutilizável (favoritável). */
export async function salvarTreinoComoModelo(
  user: NutricaoUser, treinoId: string, favorito = false,
) {
  exigirTreinador(user);
  const treino = await treinoDoTenant(user, treinoId);
  if (!treino) return null;
  const itens = await db.select().from(schema.treinoExercicios)
    .where(eq(schema.treinoExercicios.treinoId, treinoId))
    .orderBy(asc(schema.treinoExercicios.ordem));
  if (!itens.length) throw new Error('Treino sem exercícios');
  return db.transaction(async (tx) => {
    const [modelo] = await tx.insert(schema.modelos).values({
      academiaId: user.academiaId, autorId: user.id, tipo: 'TREINO',
      titulo: treino.nome.slice(0, 160), favorito,
      observacoes: treino.observacoes,
    }).returning();
    await tx.insert(schema.modeloTreinoExercicios).values(itens.map((i) => ({
      academiaId: user.academiaId, modeloId: modelo.id,
      exercicioId: i.exercicioId, series: i.series, repeticoes: i.repeticoes,
      carga: i.carga, descansoSegundos: i.descansoSegundos, ordem: i.ordem,
    })));
    return modelo;
  });
}
