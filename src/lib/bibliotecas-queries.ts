// Fase 4 bibliotecas e conteúdo — acesso ao banco. Toda query filtra por
// academiaId. Treinador (admin/personal) gerencia modelos, técnicas,
// cursos, grupos e desafios do tenant; aluno só lê técnica ativa, curso
// publicado (aulas publicadas) e os grupos/desafios de que participa, e
// atualiza o próprio progresso. Aplicar modelo clona para o cliente os
// registros reais das fases anteriores, sem tocar no modelo.
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db, schema } from '../db/client';
import {
  inteiroNaFaixa, numeroNaFaixa, parseData, parseHorario, textoLimpo, urlValida,
} from './prescricao';
import { clienteDoAluno, clienteVisivel, type PrescricaoUser } from './prescricao-queries';
import {
  desafioStatus, isModeloTipo, periodoValido, progressoPct,
  type BibliotecaTipo,
} from './bibliotecas';

export type BibliotecaUser = PrescricaoUser;
type Dados = Record<string, unknown>;

const hoje = () => new Date().toISOString().slice(0, 10);
const str = (n: number | null) => (n === null ? null : String(n));

function obrigatorio<T>(valor: T | null, mensagem: string): T {
  if (valor === null || valor === undefined) throw new Error(mensagem);
  return valor;
}

function exigirTreinador(user: BibliotecaUser) {
  if (user.role === 'aluno') {
    throw new Error('Aluno não cria nem altera a biblioteca');
  }
}

/** Clientes que o treinador pode escolher (mesma visibilidade do CRM). */
async function clientesVisiveis(user: BibliotecaUser) {
  const condicoes = [eq(schema.clientes.academiaId, user.academiaId)];
  if (user.role === 'personal') {
    condicoes.push(or(
      eq(schema.clientes.personalId, user.id),
      isNull(schema.clientes.personalId),
      eq(schema.clientes.etapaResponsavelId, user.id),
    )!);
  }
  return db.select({
    id: schema.clientes.id, nome: schema.clientes.nome,
    userId: schema.clientes.userId, personalId: schema.clientes.personalId,
  }).from(schema.clientes).where(and(...condicoes))
    .orderBy(asc(schema.clientes.nome));
}

async function modelosCompletos(user: BibliotecaUser) {
  const acad = user.academiaId;
  const modelos = await db.select().from(schema.modelos)
    .where(eq(schema.modelos.academiaId, acad))
    .orderBy(asc(schema.modelos.tipo), asc(schema.modelos.titulo));
  const ids = modelos.map((m) => m.id);
  const [exerciciosModelo, refeicoesModelo, exercicios, alimentos] = await Promise.all([
    ids.length
      ? db.select().from(schema.modeloTreinoExercicios)
          .where(and(eq(schema.modeloTreinoExercicios.academiaId, acad),
            inArray(schema.modeloTreinoExercicios.modeloId, ids)))
          .orderBy(asc(schema.modeloTreinoExercicios.ordem))
      : Promise.resolve([]),
    ids.length
      ? db.select().from(schema.modeloRefeicoes)
          .where(and(eq(schema.modeloRefeicoes.academiaId, acad),
            inArray(schema.modeloRefeicoes.modeloId, ids)))
          .orderBy(asc(schema.modeloRefeicoes.ordem), asc(schema.modeloRefeicoes.horario))
      : Promise.resolve([]),
    db.select({ id: schema.exercicios.id, nome: schema.exercicios.nome })
      .from(schema.exercicios)
      .where(eq(schema.exercicios.academiaId, acad))
      .orderBy(asc(schema.exercicios.nome)),
    db.select({ id: schema.alimentos.id, nome: schema.alimentos.nome, porcao: schema.alimentos.porcao })
      .from(schema.alimentos)
      .where(and(or(eq(schema.alimentos.academiaId, acad), isNull(schema.alimentos.academiaId)), eq(schema.alimentos.ativo, true)))
      .orderBy(asc(schema.alimentos.nome)),
  ]);
  const refeicaoIds = refeicoesModelo.map((r) => r.id);
  const itens = refeicaoIds.length
    ? await db.select().from(schema.modeloRefeicaoAlimentos)
        .where(and(eq(schema.modeloRefeicaoAlimentos.academiaId, acad),
          inArray(schema.modeloRefeicaoAlimentos.refeicaoId, refeicaoIds)))
    : [];
  const exercicioPorId = new Map(exercicios.map((e) => [e.id, e.nome]));
  const alimentoPorId = new Map(alimentos.map((a) => [a.id, a]));
  const completos = modelos.map((m) => ({
    ...m,
    exercicios: exerciciosModelo.filter((e) => e.modeloId === m.id)
      .map((e) => ({ ...e, exercicioNome: exercicioPorId.get(e.exercicioId) ?? 'Exercício removido' })),
    refeicoes: refeicoesModelo.filter((r) => r.modeloId === m.id).map((r) => ({
      ...r,
      itens: itens.filter((i) => i.refeicaoId === r.id).map((i) => ({
        ...i,
        alimentoNome: alimentoPorId.get(i.alimentoId)?.nome ?? 'Alimento removido',
        porcao: alimentoPorId.get(i.alimentoId)?.porcao ?? '',
      })),
    })),
  }));
  return { modelos: completos, exercicios, alimentos };
}

async function cursosComAulas(user: BibliotecaUser) {
  const acad = user.academiaId;
  const somentePublicado = user.role === 'aluno';
  const cursos = await db.select().from(schema.cursos)
    .where(somentePublicado
      ? and(eq(schema.cursos.academiaId, acad), eq(schema.cursos.publicado, true))
      : eq(schema.cursos.academiaId, acad))
    .orderBy(asc(schema.cursos.ordem), asc(schema.cursos.titulo));
  const ids = cursos.map((c) => c.id);
  const aulas = ids.length
    ? await db.select().from(schema.cursoAulas)
        .where(somentePublicado
          ? and(eq(schema.cursoAulas.academiaId, acad),
              inArray(schema.cursoAulas.cursoId, ids),
              eq(schema.cursoAulas.publicado, true))
          : and(eq(schema.cursoAulas.academiaId, acad),
              inArray(schema.cursoAulas.cursoId, ids)))
        .orderBy(asc(schema.cursoAulas.ordem), asc(schema.cursoAulas.titulo))
    : [];
  return cursos.map((c) => ({ ...c, aulas: aulas.filter((a) => a.cursoId === c.id) }));
}

async function gruposEDesafios(user: BibliotecaUser, clienteAlunoId: string | null) {
  const acad = user.academiaId;
  const [grupos, desafios] = await Promise.all([
    db.select().from(schema.grupos)
      .where(eq(schema.grupos.academiaId, acad))
      .orderBy(asc(schema.grupos.nome)),
    db.select().from(schema.desafios)
      .where(eq(schema.desafios.academiaId, acad))
      .orderBy(desc(schema.desafios.createdAt)),
  ]);
  const grupoIds = grupos.map((g) => g.id);
  const desafioIds = desafios.map((d) => d.id);
  const [membros, participantes, clientes] = await Promise.all([
    grupoIds.length
      ? db.select().from(schema.grupoMembros)
          .where(and(eq(schema.grupoMembros.academiaId, acad),
            inArray(schema.grupoMembros.grupoId, grupoIds)))
      : Promise.resolve([]),
    desafioIds.length
      ? db.select().from(schema.desafioParticipantes)
          .where(and(eq(schema.desafioParticipantes.academiaId, acad),
            inArray(schema.desafioParticipantes.desafioId, desafioIds)))
      : Promise.resolve([]),
    db.select({ id: schema.clientes.id, nome: schema.clientes.nome })
      .from(schema.clientes)
      .where(eq(schema.clientes.academiaId, acad)),
  ]);
  const nomePorId = new Map(clientes.map((c) => [c.id, c.nome]));
  const ehAluno = user.role === 'aluno';
  const gruposVisiveis = grupos
    .map((g) => ({
      ...g,
      membros: membros.filter((m) => m.grupoId === g.id)
        .map((m) => ({ ...m, clienteNome: nomePorId.get(m.clienteId) ?? 'Cliente' })),
    }))
    .filter((g) => !ehAluno
      || (clienteAlunoId !== null && g.membros.some((m) => m.clienteId === clienteAlunoId)));
  const desafiosVisiveis = desafios
    .map((d) => ({
      ...d,
      status: desafioStatus(d.inicio, d.fim, hoje()),
      participantes: participantes.filter((p) => p.desafioId === d.id)
        .map((p) => ({
          ...p,
          clienteNome: nomePorId.get(p.clienteId) ?? 'Cliente',
          pct: progressoPct(p.progresso, d.metaValor),
        }))
        .sort((a, b) => Number(b.progresso) - Number(a.progresso)),
    }))
    .filter((d) => !ehAluno
      || (clienteAlunoId !== null
        && d.participantes.some((p) => p.clienteId === clienteAlunoId)));
  return { grupos: gruposVisiveis, desafios: desafiosVisiveis };
}

/** Biblioteca conforme o papel: treinador vê tudo; aluno, só o liberado/dele. */
export async function getBiblioteca(user: BibliotecaUser) {
  const acad = user.academiaId;
  const tecnicas = await db.select().from(schema.tecnicas)
    .where(user.role === 'aluno'
      ? and(eq(schema.tecnicas.academiaId, acad), eq(schema.tecnicas.ativo, true))
      : eq(schema.tecnicas.academiaId, acad))
    .orderBy(asc(schema.tecnicas.nome));
  const cursos = await cursosComAulas(user);

  if (user.role === 'aluno') {
    const cliente = await clienteDoAluno(user);
    const { grupos, desafios } = await gruposEDesafios(user, cliente?.id ?? null);
    return {
      papel: user.role, clienteId: cliente?.id ?? null,
      modelos: [], exercicios: [], alimentos: [], clientes: [],
      tecnicas, cursos, grupos, desafios,
    };
  }
  const [{ modelos, exercicios, alimentos }, clientes, { grupos, desafios }] =
    await Promise.all([
      modelosCompletos(user), clientesVisiveis(user), gruposEDesafios(user, null),
    ]);
  return {
    papel: user.role, clienteId: null,
    modelos, exercicios, alimentos, clientes, tecnicas, cursos, grupos, desafios,
  };
}

async function modeloDoTenant(user: BibliotecaUser, modeloId: string) {
  const [row] = await db.select().from(schema.modelos)
    .where(and(eq(schema.modelos.id, modeloId),
      eq(schema.modelos.academiaId, user.academiaId))).limit(1);
  return row ?? null;
}

/** Cria um registro da biblioteca (só treinador). Lança Error em pt-BR. */
export async function criarBiblioteca(user: BibliotecaUser, tipo: BibliotecaTipo, d: Dados) {
  exigirTreinador(user);
  const acad = user.academiaId;
  const obs = textoLimpo(d.observacoes, 2000);

  switch (tipo) {
    case 'modelo': {
      const modeloTipo = obrigatorio(
        isModeloTipo(d.modeloTipo) ? d.modeloTipo : null,
        'Tipo do modelo deve ser treino, dieta ou cardio');
      const [row] = await db.insert(schema.modelos).values({
        academiaId: acad, autorId: user.id, tipo: modeloTipo,
        titulo: obrigatorio(textoLimpo(d.titulo, 160), 'Título do modelo é obrigatório'),
        descricao: textoLimpo(d.descricao, 2000),
        objetivo: textoLimpo(d.objetivo, 160),
        modalidade: modeloTipo === 'CARDIO'
          ? obrigatorio(textoLimpo(d.modalidade, 80), 'Modalidade do cardio é obrigatória')
          : null,
        frequenciaSemana: inteiroNaFaixa(d.frequenciaSemana, 1, 14),
        duracaoMin: inteiroNaFaixa(d.duracaoMin, 1, 600),
        intensidade: textoLimpo(d.intensidade, 80),
        kcalMeta: inteiroNaFaixa(d.kcalMeta, 500, 10000),
        observacoes: obs,
      }).returning();
      return row;
    }
    case 'modelo_exercicio': {
      const modelo = obrigatorio(
        await modeloDoTenant(user, obrigatorio(textoLimpo(d.modeloId, 64), 'Modelo é obrigatório')),
        'Modelo não pertence a esta academia');
      if (modelo.tipo !== 'TREINO') throw new Error('Exercício só entra em modelo de treino');
      const exercicioId = obrigatorio(textoLimpo(d.exercicioId, 64), 'Exercício é obrigatório');
      const [ex] = await db.select({ id: schema.exercicios.id }).from(schema.exercicios)
        .where(and(eq(schema.exercicios.id, exercicioId),
          eq(schema.exercicios.academiaId, acad))).limit(1);
      if (!ex) throw new Error('Exercício não pertence a esta academia');
      const [row] = await db.insert(schema.modeloTreinoExercicios).values({
        academiaId: acad, modeloId: modelo.id, exercicioId,
        series: inteiroNaFaixa(d.series, 1, 20) ?? 3,
        repeticoes: textoLimpo(d.repeticoes, 32),
        carga: str(numeroNaFaixa(d.carga, 0, 1000)),
        descansoSegundos: inteiroNaFaixa(d.descansoSegundos, 0, 3600),
        ordem: inteiroNaFaixa(d.ordem, 0, 100) ?? 0,
      }).returning();
      return row;
    }
    case 'modelo_refeicao': {
      const modelo = obrigatorio(
        await modeloDoTenant(user, obrigatorio(textoLimpo(d.modeloId, 64), 'Modelo é obrigatório')),
        'Modelo não pertence a esta academia');
      if (modelo.tipo !== 'DIETA') throw new Error('Refeição só entra em modelo de dieta');
      const [row] = await db.insert(schema.modeloRefeicoes).values({
        academiaId: acad, modeloId: modelo.id,
        nome: obrigatorio(textoLimpo(d.nome, 120), 'Nome da refeição é obrigatório'),
        horario: parseHorario(d.horario),
        ordem: inteiroNaFaixa(d.ordem, 0, 50) ?? 0,
        observacoes: obs,
      }).returning();
      return row;
    }
    case 'modelo_refeicao_alimento': {
      const refeicaoId = obrigatorio(textoLimpo(d.refeicaoId, 64), 'Refeição do modelo é obrigatória');
      const alimentoId = obrigatorio(textoLimpo(d.alimentoId, 64), 'Alimento é obrigatório');
      const [ref] = await db.select({ id: schema.modeloRefeicoes.id })
        .from(schema.modeloRefeicoes)
        .where(and(eq(schema.modeloRefeicoes.id, refeicaoId),
          eq(schema.modeloRefeicoes.academiaId, acad))).limit(1);
      if (!ref) throw new Error('Refeição do modelo não pertence a esta academia');
      const [alimento] = await db.select({ id: schema.alimentos.id })
        .from(schema.alimentos)
        .where(and(eq(schema.alimentos.id, alimentoId),
          eq(schema.alimentos.academiaId, acad))).limit(1);
      if (!alimento) throw new Error('Alimento não pertence a esta academia');
      const [row] = await db.insert(schema.modeloRefeicaoAlimentos).values({
        academiaId: acad, refeicaoId, alimentoId,
        quantidade: str(obrigatorio(
          numeroNaFaixa(d.quantidade ?? 1, 0.05, 50), 'Quantidade inválida'))!,
        observacoes: obs,
      }).returning();
      return row;
    }
    case 'tecnica': {
      const videoUrl = d.videoUrl ? obrigatorio(urlValida(d.videoUrl), 'URL do vídeo inválida (use http/https)') : null;
      const [row] = await db.insert(schema.tecnicas).values({
        academiaId: acad, autorId: user.id,
        nome: obrigatorio(textoLimpo(d.nome, 160), 'Nome da técnica é obrigatório'),
        descricao: textoLimpo(d.descricao, 5000),
        videoUrl,
        grupoMuscular: textoLimpo(d.grupoMuscular, 40),
      }).returning();
      return row;
    }
    case 'curso': {
      const capaUrl = d.capaUrl ? obrigatorio(urlValida(d.capaUrl), 'URL da capa inválida (use http/https)') : null;
      const [row] = await db.insert(schema.cursos).values({
        academiaId: acad, autorId: user.id,
        titulo: obrigatorio(textoLimpo(d.titulo, 160), 'Título do curso é obrigatório'),
        descricao: textoLimpo(d.descricao, 5000),
        capaUrl,
        publicado: d.publicado === true || d.publicado === 'true' || d.publicado === 'on',
        ordem: inteiroNaFaixa(d.ordem, 0, 100) ?? 0,
      }).returning();
      return row;
    }
    case 'aula': {
      const cursoId = obrigatorio(textoLimpo(d.cursoId, 64), 'Curso é obrigatório');
      const [curso] = await db.select({ id: schema.cursos.id }).from(schema.cursos)
        .where(and(eq(schema.cursos.id, cursoId),
          eq(schema.cursos.academiaId, acad))).limit(1);
      if (!curso) throw new Error('Curso não pertence a esta academia');
      const [row] = await db.insert(schema.cursoAulas).values({
        academiaId: acad, cursoId,
        titulo: obrigatorio(textoLimpo(d.titulo, 160), 'Título da aula é obrigatório'),
        descricao: textoLimpo(d.descricao, 5000),
        url: obrigatorio(urlValida(d.url), 'URL da aula inválida (use http/https)'),
        duracaoMin: inteiroNaFaixa(d.duracaoMin, 1, 1440),
        ordem: inteiroNaFaixa(d.ordem, 0, 500) ?? 0,
        publicado: !(d.publicado === false || d.publicado === 'false'),
      }).returning();
      return row;
    }
    case 'grupo': {
      const [row] = await db.insert(schema.grupos).values({
        academiaId: acad, autorId: user.id,
        nome: obrigatorio(textoLimpo(d.nome, 160), 'Nome do grupo é obrigatório'),
        descricao: textoLimpo(d.descricao, 2000),
      }).returning();
      return row;
    }
    case 'grupo_membro': {
      const grupoId = obrigatorio(textoLimpo(d.grupoId, 64), 'Grupo é obrigatório');
      const clienteId = obrigatorio(textoLimpo(d.clienteId, 64), 'Cliente é obrigatório');
      const [grupo] = await db.select({ id: schema.grupos.id }).from(schema.grupos)
        .where(and(eq(schema.grupos.id, grupoId),
          eq(schema.grupos.academiaId, acad))).limit(1);
      if (!grupo) throw new Error('Grupo não pertence a esta academia');
      if (!(await clienteVisivel(user, clienteId))) {
        throw new Error('Cliente não visível para você nesta academia');
      }
      const [row] = await db.insert(schema.grupoMembros).values({
        academiaId: acad, grupoId, clienteId,
      }).onConflictDoNothing().returning();
      return row ?? { grupoId, clienteId, jaEraMembro: true };
    }
    case 'desafio': {
      const inicio = parseData(d.inicio);
      const fim = parseData(d.fim);
      if (!periodoValido(inicio, fim)) throw new Error('Fim do desafio antes do início');
      let grupoId: string | null = null;
      if (d.grupoId) {
        grupoId = obrigatorio(textoLimpo(d.grupoId, 64), 'Grupo inválido');
        const [grupo] = await db.select({ id: schema.grupos.id }).from(schema.grupos)
          .where(and(eq(schema.grupos.id, grupoId),
            eq(schema.grupos.academiaId, acad))).limit(1);
        if (!grupo) throw new Error('Grupo não pertence a esta academia');
      }
      const [row] = await db.insert(schema.desafios).values({
        academiaId: acad, autorId: user.id, grupoId,
        titulo: obrigatorio(textoLimpo(d.titulo, 160), 'Título do desafio é obrigatório'),
        descricao: textoLimpo(d.descricao, 5000),
        inicio, fim,
        metaDescricao: textoLimpo(d.metaDescricao, 160),
        metaValor: str(numeroNaFaixa(d.metaValor, 0.01, 1000000)),
        unidade: textoLimpo(d.unidade, 32),
      }).returning();
      return row;
    }
    case 'desafio_participante': {
      const desafioId = obrigatorio(textoLimpo(d.desafioId, 64), 'Desafio é obrigatório');
      const clienteId = obrigatorio(textoLimpo(d.clienteId, 64), 'Cliente é obrigatório');
      const [desafio] = await db.select({ id: schema.desafios.id }).from(schema.desafios)
        .where(and(eq(schema.desafios.id, desafioId),
          eq(schema.desafios.academiaId, acad))).limit(1);
      if (!desafio) throw new Error('Desafio não pertence a esta academia');
      if (!(await clienteVisivel(user, clienteId))) {
        throw new Error('Cliente não visível para você nesta academia');
      }
      const [row] = await db.insert(schema.desafioParticipantes).values({
        academiaId: acad, desafioId, clienteId,
        progresso: str(numeroNaFaixa(d.progresso ?? 0, 0, 1000000) ?? 0)!,
      }).onConflictDoNothing().returning();
      return row ?? { desafioId, clienteId, jaParticipava: true };
    }
  }
}

const TABELAS = {
  modelo: schema.modelos,
  modelo_exercicio: schema.modeloTreinoExercicios,
  modelo_refeicao: schema.modeloRefeicoes,
  modelo_refeicao_alimento: schema.modeloRefeicaoAlimentos,
  tecnica: schema.tecnicas,
  curso: schema.cursos,
  aula: schema.cursoAulas,
  grupo: schema.grupos,
  grupo_membro: schema.grupoMembros,
  desafio: schema.desafios,
  desafio_participante: schema.desafioParticipantes,
} as const;

/** Exclui um registro da biblioteca do tenant (só treinador). */
export async function excluirBiblioteca(
  user: BibliotecaUser, tipo: BibliotecaTipo, registroId: string,
) {
  exigirTreinador(user);
  const tabela: any = TABELAS[tipo];
  const apagados = await db.delete(tabela)
    .where(and(eq(tabela.id, registroId), eq(tabela.academiaId, user.academiaId)))
    .returning({ id: tabela.id });
  return apagados.length > 0;
}

/**
 * Aplica um modelo a um cliente: clona treino/dieta/cardio reais das fases
 * anteriores. O modelo não é alterado e o clone é independente dele.
 * Retorna null se modelo/cliente não forem visíveis no tenant.
 */
export async function aplicarModelo(
  user: BibliotecaUser, modeloId: string, clienteId: string,
) {
  exigirTreinador(user);
  const modelo = await modeloDoTenant(user, modeloId);
  const cliente = await clienteVisivel(user, clienteId);
  if (!modelo || !cliente) return null;
  const acad = user.academiaId;

  if (modelo.tipo === 'TREINO') {
    if (!cliente.userId) {
      throw new Error('Cliente sem login de aluno: vincule o aluno antes de aplicar treino');
    }
    const itens = await db.select().from(schema.modeloTreinoExercicios)
      .where(and(eq(schema.modeloTreinoExercicios.academiaId, acad),
        eq(schema.modeloTreinoExercicios.modeloId, modelo.id)))
      .orderBy(asc(schema.modeloTreinoExercicios.ordem));
    if (itens.length === 0) throw new Error('Modelo de treino sem exercícios');
    await db.update(schema.treinos).set({ ativo: false, updatedAt: new Date() })
      .where(and(eq(schema.treinos.academiaId, acad), eq(schema.treinos.alunoId, cliente.userId)));
    const [treino] = await db.insert(schema.treinos).values({
      academiaId: acad,
      nome: modelo.titulo,
      personalId: user.role === 'personal' ? user.id : (cliente.personalId ?? user.id),
      alunoId: cliente.userId,
      observacoes: modelo.observacoes ?? modelo.descricao,
    }).returning();
    await db.insert(schema.treinoExercicios).values(itens.map((i) => ({
      treinoId: treino.id, exercicioId: i.exercicioId,
      series: i.series, repeticoes: i.repeticoes, carga: i.carga,
      descansoSegundos: i.descansoSegundos, ordem: i.ordem,
    })));
    return { tipo: modelo.tipo, registroId: treino.id, itens: itens.length };
  }

  if (modelo.tipo === 'DIETA') {
    const refeicoesModelo = await db.select().from(schema.modeloRefeicoes)
      .where(and(eq(schema.modeloRefeicoes.academiaId, acad),
        eq(schema.modeloRefeicoes.modeloId, modelo.id)))
      .orderBy(asc(schema.modeloRefeicoes.ordem));
    if (refeicoesModelo.length === 0) throw new Error('Modelo de dieta sem refeições');
    await db.update(schema.planosAlimentares).set({ ativo: false, updatedAt: new Date() })
      .where(and(eq(schema.planosAlimentares.academiaId, acad),
        eq(schema.planosAlimentares.clienteId, clienteId)));
    const [plano] = await db.insert(schema.planosAlimentares).values({
      academiaId: acad, clienteId, autorId: user.id,
      titulo: modelo.titulo, objetivo: modelo.objetivo,
      kcalMeta: modelo.kcalMeta, proteinaMetaG: modelo.proteinaMetaG,
      carboMetaG: modelo.carboMetaG, gorduraMetaG: modelo.gorduraMetaG,
      fibraMetaG: modelo.fibraMetaG, ativo: true,
      observacoes: modelo.observacoes ?? modelo.descricao,
    }).returning();
    let totalItens = 0;
    for (const ref of refeicoesModelo) {
      const [novaRef] = await db.insert(schema.refeicoes).values({
        academiaId: acad, planoId: plano.id, nome: ref.nome,
        horario: ref.horario, ordem: ref.ordem, observacoes: ref.observacoes,
      }).returning();
      const itens = await db.select().from(schema.modeloRefeicaoAlimentos)
        .where(and(eq(schema.modeloRefeicaoAlimentos.academiaId, acad),
          eq(schema.modeloRefeicaoAlimentos.refeicaoId, ref.id)));
      if (itens.length) {
        await db.insert(schema.refeicaoAlimentos).values(itens.map((i) => ({
          academiaId: acad, refeicaoId: novaRef.id, alimentoId: i.alimentoId,
          quantidade: i.quantidade, gramas: i.gramas, medidaCaseira: i.medidaCaseira,
          substitutos: i.substitutos, ordem: i.ordem, observacoes: i.observacoes,
        })));
        totalItens += itens.length;
      }
    }
    return { tipo: modelo.tipo, registroId: plano.id, itens: totalItens };
  }

  const [cardio] = await db.insert(schema.planosCardio).values({
    academiaId: acad, clienteId, autorId: user.id,
    titulo: modelo.titulo,
    modalidade: obrigatorio(modelo.modalidade, 'Modelo de cardio sem modalidade'),
    frequenciaSemana: modelo.frequenciaSemana,
    duracaoMin: modelo.duracaoMin,
    intensidade: modelo.intensidade,
    observacoes: modelo.observacoes ?? modelo.descricao,
  }).returning();
  return { tipo: modelo.tipo, registroId: cardio.id, itens: 1 };
}

/**
 * Atualiza o progresso num desafio. Treinador atualiza participante
 * visível; aluno, só o próprio. Retorna a linha ou null.
 */
export async function atualizarProgresso(
  user: BibliotecaUser, participanteId: string, progressoBruto: unknown,
) {
  const progresso = obrigatorio(
    numeroNaFaixa(progressoBruto, 0, 1000000), 'Progresso inválido');
  const [participante] = await db.select().from(schema.desafioParticipantes)
    .where(and(eq(schema.desafioParticipantes.id, participanteId),
      eq(schema.desafioParticipantes.academiaId, user.academiaId))).limit(1);
  if (!participante) return null;
  if (user.role === 'aluno') {
    const cliente = await clienteDoAluno(user);
    if (!cliente || cliente.id !== participante.clienteId) return null;
  } else if (!(await clienteVisivel(user, participante.clienteId))) {
    return null;
  }
  const [row] = await db.update(schema.desafioParticipantes)
    .set({ progresso: String(progresso), updatedAt: new Date() })
    .where(and(eq(schema.desafioParticipantes.id, participanteId),
      eq(schema.desafioParticipantes.academiaId, user.academiaId)))
    .returning();
  return row ?? null;
}
