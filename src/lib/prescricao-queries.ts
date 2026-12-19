// Fase 3 prescrição — acesso ao banco. Toda query filtra por academiaId e
// passa pela visibilidade do cliente: admin vê todo o tenant; personal vê
// os clientes dele, os sem personal e os da etapa dele (mesma regra do CRM
// da Fase 2); aluno vê só o próprio cadastro vinculado (userId).
import { and, asc, desc, eq, inArray, isNull, like, or } from 'drizzle-orm';
import { macrosPorGramas } from './nutricao';
import { notificar } from './notificar';
import { podeAvisarRegistroHoje } from './adesao';
import { db, schema } from '../db/client';
import {
  imc, inteiroNaFaixa, macrosDoItem, numeroNaFaixa, parseData, parseHorario,
  somarMacros, textoLimpo, urlValida, ARQUIVO_TIPOS,
  type ArquivoTipo, type RegistroTipo,
} from './prescricao';

export interface PrescricaoUser {
  id: string;
  role: 'admin' | 'personal' | 'aluno';
  academiaId: string;
}

const hoje = () => new Date().toISOString().slice(0, 10);
const str = (n: number | null) => (n === null ? null : String(n));

export async function clienteVisivel(user: PrescricaoUser, clienteId: string) {
  const condicoes = [
    eq(schema.clientes.id, clienteId),
    eq(schema.clientes.academiaId, user.academiaId),
  ];
  if (user.role === 'personal') {
    condicoes.push(or(
      eq(schema.clientes.personalId, user.id),
      isNull(schema.clientes.personalId),
      eq(schema.clientes.etapaResponsavelId, user.id),
    )!);
  } else if (user.role === 'aluno') {
    condicoes.push(eq(schema.clientes.userId, user.id));
  }
  const [row] = await db.select().from(schema.clientes)
    .where(and(...condicoes)).limit(1);
  return row ?? null;
}

/** Cadastro de cliente vinculado ao login do aluno, se existir. */
export async function clienteDoAluno(user: PrescricaoUser) {
  const [row] = await db.select().from(schema.clientes)
    .where(and(
      eq(schema.clientes.academiaId, user.academiaId),
      eq(schema.clientes.userId, user.id),
    )).limit(1);
  return row ?? null;
}

export async function getPrescricao(user: PrescricaoUser, clienteId: string) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const acad = user.academiaId;
  const doCliente = (t: { academiaId: any; clienteId: any }) =>
    and(eq(t.academiaId, acad), eq(t.clienteId, clienteId));

  const [alimentos, planos, cardio, avaliacoes, arquivos, feedbacks, diario, notas] =
    await Promise.all([
      // Fase B: base global (academiaId NULL) + alimentos próprios do tenant.
      db.select().from(schema.alimentos)
        .where(and(
          or(eq(schema.alimentos.academiaId, acad), isNull(schema.alimentos.academiaId)),
          eq(schema.alimentos.ativo, true),
        ))
        .orderBy(asc(schema.alimentos.nome)),
      // Aluno só recebe a dieta ativa; treinador vê todas.
      db.select().from(schema.planosAlimentares)
        .where(user.role === 'aluno'
          ? and(doCliente(schema.planosAlimentares), eq(schema.planosAlimentares.ativo, true))
          : doCliente(schema.planosAlimentares))
        .orderBy(desc(schema.planosAlimentares.ativo), desc(schema.planosAlimentares.createdAt)),
      db.select().from(schema.planosCardio)
        .where(user.role === 'aluno'
          ? and(doCliente(schema.planosCardio), eq(schema.planosCardio.ativo, true))
          : doCliente(schema.planosCardio))
        .orderBy(desc(schema.planosCardio.ativo), desc(schema.planosCardio.createdAt)),
      db.select().from(schema.avaliacoesFisicas)
        .where(doCliente(schema.avaliacoesFisicas))
        .orderBy(desc(schema.avaliacoesFisicas.data)),
      db.select().from(schema.clienteArquivos)
        .where(doCliente(schema.clienteArquivos))
        .orderBy(desc(schema.clienteArquivos.createdAt)),
      db.select().from(schema.feedbacks)
        .where(doCliente(schema.feedbacks))
        .orderBy(desc(schema.feedbacks.createdAt)),
      db.select().from(schema.diarioRegistros)
        .where(doCliente(schema.diarioRegistros))
        .orderBy(desc(schema.diarioRegistros.data)),
      // Notas internas nunca vão ao aluno; ele recebe só as orientações
      // (visivelAluno=true, Fase C). Treinador vê todas.
      user.role === 'aluno'
        ? db.select().from(schema.notasCliente)
            .where(and(doCliente(schema.notasCliente),
              eq(schema.notasCliente.visivelAluno, true)))
            .orderBy(desc(schema.notasCliente.fixada), desc(schema.notasCliente.createdAt))
        : db.select().from(schema.notasCliente)
            .where(doCliente(schema.notasCliente))
            .orderBy(desc(schema.notasCliente.fixada), desc(schema.notasCliente.createdAt)),
    ]);

  // Refeições + itens de todos os planos do cliente, com macros somados.
  const planoIds = planos.map((p) => p.id);
  const refeicoes = planoIds.length
    ? await db.select().from(schema.refeicoes)
        .where(and(eq(schema.refeicoes.academiaId, acad), inArray(schema.refeicoes.planoId, planoIds)))
        .orderBy(asc(schema.refeicoes.ordem), asc(schema.refeicoes.horario))
    : [];
  const refeicaoIds = refeicoes.map((r) => r.id);
  const itens = refeicaoIds.length
    ? await db.select().from(schema.refeicaoAlimentos)
        .where(and(
          eq(schema.refeicaoAlimentos.academiaId, acad),
          inArray(schema.refeicaoAlimentos.refeicaoId, refeicaoIds),
        )).orderBy(asc(schema.refeicaoAlimentos.ordem))
    : [];
  const alimentoPorId = new Map(alimentos.map((a) => [a.id, a]));
  const planosCompletos = planos.map((plano) => {
    const refs = refeicoes.filter((r) => r.planoId === plano.id).map((r) => {
      const meus = itens.filter((i) => i.refeicaoId === r.id).map((i) => {
        const alimento = alimentoPorId.get(i.alimentoId);
        return {
          ...i,
          alimentoNome: alimento?.nome ?? 'Alimento removido',
          porcao: alimento?.porcao ?? '',
          categoria: alimento?.categoria ?? null,
          // Fase B: gramas mandam no cálculo; quantidade é o legado.
          macros: alimento
            ? (i.gramas ? macrosPorGramas(alimento, i.gramas) : macrosDoItem(alimento, i.quantidade))
            : null,
        };
      });
      return {
        ...r,
        itens: meus,
        macros: somarMacros(meus.map((i) => i.macros).filter(Boolean) as any[]),
      };
    });
    return { ...plano, refeicoes: refs, macros: somarMacros(refs.map((r) => r.macros)) };
  });

  return {
    cliente: {
      id: cliente.id, nome: cliente.nome, userId: cliente.userId,
      personalId: cliente.personalId, alturaCm: cliente.alturaCm,
      sexo: cliente.sexo, dataNascimento: cliente.dataNascimento,
    },
    alimentos,
    planosAlimentares: planosCompletos,
    planosCardio: cardio,
    avaliacoes: avaliacoes.map((a) => ({
      ...a, imc: imc(a.pesoKg, a.alturaCm ?? cliente.alturaCm),
    })),
    arquivos,
    feedbacks,
    diario,
    notas,
    // Orientações do treinador visíveis ao aluno (Fase C).
    orientacoes: notas.filter((n) => n.visivelAluno),
  };
}

type Dados = Record<string, unknown>;

/** true/false vindos de JSON ou formulário; resto = não informado. */
const boolOuNulo = (v: unknown): boolean | null =>
  v === true || v === 'true' || v === 'on' ? true
    : v === false || v === 'false' ? false : null;

/**
 * Avisa o personal que o aluno registrou (diário/check), no máximo
 * 1x/dia por aluno (anti-spam da Fase C). Falha aqui não derruba o
 * registro do aluno.
 */
export async function avisarPersonalRegistro(
  user: PrescricaoUser,
  cliente: { id: string; nome: string; personalId: string | null },
  detalhe: string,
) {
  if (user.role !== 'aluno' || !cliente.personalId) return;
  try {
    const [ultimo] = await db.select({ createdAt: schema.notificacoes.createdAt })
      .from(schema.notificacoes)
      .where(and(
        eq(schema.notificacoes.academiaId, user.academiaId),
        eq(schema.notificacoes.userId, cliente.personalId),
        eq(schema.notificacoes.tipo, 'ADESAO'),
        eq(schema.notificacoes.referenciaId, cliente.id),
        like(schema.notificacoes.titulo, 'Aluno registrou%'),
      )).orderBy(desc(schema.notificacoes.createdAt)).limit(1);
    if (!podeAvisarRegistroHoje(ultimo?.createdAt?.toISOString() ?? null, hoje())) return;
    await notificar(
      user.academiaId, cliente.personalId, 'ADESAO',
      `Aluno registrou: ${cliente.nome.split(' ')[0]}`,
      detalhe, `/app/personal/clientes/${cliente.id}`, cliente.id,
    );
  } catch { /* aviso é acessório: registro já gravado */ }
}

function obrigatorio<T>(valor: T | null, mensagem: string): T {
  if (valor === null || valor === undefined) throw new Error(mensagem);
  return valor;
}

/**
 * Cria um registro de prescrição. Treinador cria qualquer tipo; aluno só
 * feedback e diário no próprio cadastro. Retorna a linha criada ou lança
 * Error com motivo em pt-BR (a API traduz para 400/409).
 */
export async function criarRegistro(
  user: PrescricaoUser, clienteId: string, tipo: RegistroTipo, d: Dados,
) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  if (user.role === 'aluno' && tipo !== 'feedback' && tipo !== 'diario') {
    throw new Error('Aluno só registra feedback e diário');
  }
  const base = { academiaId: user.academiaId, clienteId, autorId: user.id };
  const obs = textoLimpo(d.observacoes, 2000);

  switch (tipo) {
    case 'alimento': {
      const nome = obrigatorio(textoLimpo(d.nome, 160), 'Nome do alimento é obrigatório');
      const [row] = await db.insert(schema.alimentos).values({
        academiaId: user.academiaId, nome,
        porcao: textoLimpo(d.porcao, 80) ?? '100 g',
        kcal: str(numeroNaFaixa(d.kcal, 0, 2000) ?? 0)!,
        proteinaG: str(numeroNaFaixa(d.proteinaG, 0, 500) ?? 0)!,
        carboG: str(numeroNaFaixa(d.carboG, 0, 500) ?? 0)!,
        gorduraG: str(numeroNaFaixa(d.gorduraG, 0, 500) ?? 0)!,
        fibraG: str(numeroNaFaixa(d.fibraG, 0, 200) ?? 0)!,
        categoria: textoLimpo(d.categoria, 60) ?? 'Próprio da academia',
        fonte: 'Alimento da academia',
        porcaoGramas: inteiroNaFaixa(d.porcaoGramas, 1, 2000) ?? 100,
        medidaCaseira: textoLimpo(d.medidaCaseira, 80),
        medidaCaseiraGramas: inteiroNaFaixa(d.medidaCaseiraGramas, 1, 2000),
      }).returning();
      return row;
    }
    case 'plano_alimentar': {
      const [row] = await db.insert(schema.planosAlimentares).values({
        ...base,
        titulo: obrigatorio(textoLimpo(d.titulo, 160), 'Título do plano é obrigatório'),
        objetivo: textoLimpo(d.objetivo, 160),
        kcalMeta: inteiroNaFaixa(d.kcalMeta, 500, 10000),
        proteinaMetaG: inteiroNaFaixa(d.proteinaMetaG, 0, 1000),
        carboMetaG: inteiroNaFaixa(d.carboMetaG, 0, 1500),
        gorduraMetaG: inteiroNaFaixa(d.gorduraMetaG, 0, 500),
        fibraMetaG: inteiroNaFaixa(d.fibraMetaG, 0, 200),
        inicio: parseData(d.inicio), fim: parseData(d.fim),
        observacoes: obs,
      }).returning();
      return row;
    }
    case 'refeicao': {
      const planoId = obrigatorio(textoLimpo(d.planoId, 64), 'Plano da refeição é obrigatório');
      const [plano] = await db.select({ id: schema.planosAlimentares.id })
        .from(schema.planosAlimentares)
        .where(and(
          eq(schema.planosAlimentares.id, planoId),
          eq(schema.planosAlimentares.academiaId, user.academiaId),
          eq(schema.planosAlimentares.clienteId, clienteId),
        )).limit(1);
      if (!plano) throw new Error('Plano alimentar não pertence a este cliente');
      const [row] = await db.insert(schema.refeicoes).values({
        academiaId: user.academiaId, planoId,
        nome: obrigatorio(textoLimpo(d.nome, 120), 'Nome da refeição é obrigatório'),
        horario: parseHorario(d.horario),
        ordem: inteiroNaFaixa(d.ordem, 0, 50) ?? 0,
        observacoes: obs,
      }).returning();
      return row;
    }
    case 'refeicao_alimento': {
      const refeicaoId = obrigatorio(textoLimpo(d.refeicaoId, 64), 'Refeição é obrigatória');
      const alimentoId = obrigatorio(textoLimpo(d.alimentoId, 64), 'Alimento é obrigatório');
      const [ref] = await db.select({ id: schema.refeicoes.id })
        .from(schema.refeicoes)
        .innerJoin(schema.planosAlimentares,
          eq(schema.refeicoes.planoId, schema.planosAlimentares.id))
        .where(and(
          eq(schema.refeicoes.id, refeicaoId),
          eq(schema.refeicoes.academiaId, user.academiaId),
          eq(schema.planosAlimentares.clienteId, clienteId),
        )).limit(1);
      if (!ref) throw new Error('Refeição não pertence a este cliente');
      const [alimento] = await db.select({ id: schema.alimentos.id })
        .from(schema.alimentos)
        .where(and(
          eq(schema.alimentos.id, alimentoId),
          or(eq(schema.alimentos.academiaId, user.academiaId),
            isNull(schema.alimentos.academiaId)),
        )).limit(1);
      if (!alimento) throw new Error('Alimento não pertence a esta academia');
      const [row] = await db.insert(schema.refeicaoAlimentos).values({
        academiaId: user.academiaId, refeicaoId, alimentoId,
        quantidade: str(obrigatorio(
          numeroNaFaixa(d.quantidade ?? 1, 0.05, 50), 'Quantidade inválida'))!,
        gramas: inteiroNaFaixa(d.gramas, 1, 2000),
        medidaCaseira: textoLimpo(d.medidaCaseira, 80),
        observacoes: obs,
      }).returning();
      return row;
    }
    case 'plano_cardio': {
      const [row] = await db.insert(schema.planosCardio).values({
        ...base,
        titulo: obrigatorio(textoLimpo(d.titulo, 160), 'Título do cardio é obrigatório'),
        modalidade: obrigatorio(textoLimpo(d.modalidade, 80), 'Modalidade é obrigatória'),
        frequenciaSemana: inteiroNaFaixa(d.frequenciaSemana, 1, 14),
        duracaoMin: inteiroNaFaixa(d.duracaoMin, 1, 600),
        intensidade: textoLimpo(d.intensidade, 80),
        inicio: parseData(d.inicio), fim: parseData(d.fim),
        observacoes: obs,
      }).returning();
      return row;
    }
    case 'avaliacao': {
      const [row] = await db.insert(schema.avaliacoesFisicas).values({
        ...base,
        data: parseData(d.data) ?? hoje(),
        pesoKg: str(numeroNaFaixa(d.pesoKg, 20, 400)),
        alturaCm: inteiroNaFaixa(d.alturaCm, 50, 260) ?? cliente.alturaCm,
        gorduraPct: str(numeroNaFaixa(d.gorduraPct, 1, 80)),
        massaMuscularKg: str(numeroNaFaixa(d.massaMuscularKg, 5, 200)),
        cinturaCm: str(numeroNaFaixa(d.cinturaCm, 30, 300)),
        quadrilCm: str(numeroNaFaixa(d.quadrilCm, 30, 300)),
        peitoCm: str(numeroNaFaixa(d.peitoCm, 30, 300)),
        bracoCm: str(numeroNaFaixa(d.bracoCm, 10, 100)),
        coxaCm: str(numeroNaFaixa(d.coxaCm, 20, 150)),
        observacoes: obs,
      }).returning();
      return row;
    }
    case 'arquivo': {
      const tipoArquivo = (ARQUIVO_TIPOS as readonly string[]).includes(String(d.tipoArquivo))
        ? (d.tipoArquivo as ArquivoTipo) : null;
      const [row] = await db.insert(schema.clienteArquivos).values({
        ...base,
        tipo: obrigatorio(tipoArquivo, 'Tipo do arquivo deve ser foto ou exame'),
        titulo: obrigatorio(textoLimpo(d.titulo, 160), 'Título do arquivo é obrigatório'),
        url: obrigatorio(urlValida(d.url), 'URL inválida (use http/https)'),
        data: parseData(d.data) ?? hoje(),
        observacoes: obs,
      }).returning();
      return row;
    }
    case 'feedback': {
      const [row] = await db.insert(schema.feedbacks).values({
        ...base,
        autorTipo: user.role === 'aluno' ? 'aluno' : 'treinador',
        nota: inteiroNaFaixa(d.nota, 1, 5),
        texto: obrigatorio(textoLimpo(d.texto, 5000), 'Texto do feedback é obrigatório'),
      }).returning();
      return row;
    }
    case 'diario': {
      const fotoBruta = textoLimpo(d.fotoUrl, 2000);
      const valores = {
        ...base,
        data: parseData(d.data) ?? hoje(),
        humor: inteiroNaFaixa(d.humor, 1, 5),
        sonoHoras: str(numeroNaFaixa(d.sonoHoras, 0, 24)),
        aguaMl: inteiroNaFaixa(d.aguaMl, 0, 10000),
        texto: textoLimpo(d.texto, 5000),
        // Fase C: adesão do dia (refeição/treino feitos, peso, foto URL).
        refeicaoFeita: boolOuNulo(d.refeicaoFeita),
        treinoFeito: boolOuNulo(d.treinoFeito),
        pesoKg: str(numeroNaFaixa(d.pesoKg, 20, 400)),
        fotoUrl: fotoBruta ? obrigatorio(urlValida(fotoBruta), 'URL da foto inválida (use http/https)') : null,
        registradoEm: new Date(),
      };
      if (valores.humor === null && valores.sonoHoras === null
        && valores.aguaMl === null && !valores.texto
        && valores.refeicaoFeita === null && valores.treinoFeito === null
        && valores.pesoKg === null && !valores.fotoUrl) {
        throw new Error('Diário precisa de refeição, treino, peso, foto, humor, sono, água ou texto');
      }
      // Um registro por dia: reenviar o mesmo dia atualiza. Campo não
      // informado no reenvio preserva o que já estava (não apaga).
      const [existente] = await db.select({ id: schema.diarioRegistros.id })
        .from(schema.diarioRegistros)
        .where(and(
          eq(schema.diarioRegistros.academiaId, user.academiaId),
          eq(schema.diarioRegistros.clienteId, clienteId),
          eq(schema.diarioRegistros.data, valores.data),
        )).limit(1);
      const atualizacao: Record<string, unknown> = {
        registradoEm: valores.registradoEm, autorId: user.id, updatedAt: new Date(),
      };
      for (const campo of ['humor', 'sonoHoras', 'aguaMl', 'texto',
        'refeicaoFeita', 'treinoFeito', 'pesoKg', 'fotoUrl'] as const) {
        if (valores[campo] !== null) atualizacao[campo] = valores[campo];
      }
      const [row] = await db.insert(schema.diarioRegistros).values(valores)
        .onConflictDoUpdate({
          target: [schema.diarioRegistros.clienteId, schema.diarioRegistros.data],
          set: atualizacao,
        }).returning();
      if (!existente) {
        const partes = [
          valores.refeicaoFeita ? 'refeição feita' : null,
          valores.treinoFeito ? 'treino feito' : null,
          valores.pesoKg ? `peso ${Number(valores.pesoKg).toLocaleString('pt-BR')} kg` : null,
        ].filter(Boolean);
        await avisarPersonalRegistro(user, cliente,
          partes.length ? `Registrou no diário: ${partes.join(', ')}.` : 'Registrou no diário de hoje.');
      }
      return row;
    }
    case 'nota': {
      const visivelAluno = boolOuNulo(d.visivelAluno) === true;
      const [row] = await db.insert(schema.notasCliente).values({
        ...base,
        titulo: textoLimpo(d.titulo, 160),
        texto: obrigatorio(textoLimpo(d.texto, 5000), 'Texto da nota é obrigatório'),
        fixada: boolOuNulo(d.fixada) === true,
        visivelAluno,
      }).returning();
      // Orientação nova avisa o aluno (push via notificar); nota interna, não.
      if (visivelAluno && cliente.userId) {
        try {
          await notificar(user.academiaId, cliente.userId, 'ADESAO',
            'Nova orientação do seu treinador',
            row.titulo ?? row.texto.slice(0, 120), '/app/adesao', cliente.id);
        } catch { /* aviso acessório */ }
      }
      return row;
    }
  }
}

const TABELAS = {
  alimento: schema.alimentos,
  plano_alimentar: schema.planosAlimentares,
  refeicao: schema.refeicoes,
  refeicao_alimento: schema.refeicaoAlimentos,
  plano_cardio: schema.planosCardio,
  avaliacao: schema.avaliacoesFisicas,
  arquivo: schema.clienteArquivos,
  feedback: schema.feedbacks,
  diario: schema.diarioRegistros,
  nota: schema.notasCliente,
} as const;

/** Exclui um registro do cliente (alimento: do tenant, se não estiver em uso). */
export async function excluirRegistro(
  user: PrescricaoUser, clienteId: string, tipo: RegistroTipo, registroId: string,
) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return false;
  if (user.role === 'aluno' && tipo !== 'feedback' && tipo !== 'diario') {
    throw new Error('Aluno só exclui feedback e diário próprios');
  }
  // Refeição/item não têm clienteId: confirma o dono via plano antes.
  if (tipo === 'refeicao' || tipo === 'refeicao_alimento') {
    const [dono] = tipo === 'refeicao'
      ? await db.select({ clienteId: schema.planosAlimentares.clienteId })
          .from(schema.refeicoes)
          .innerJoin(schema.planosAlimentares,
            eq(schema.refeicoes.planoId, schema.planosAlimentares.id))
          .where(and(eq(schema.refeicoes.id, registroId),
            eq(schema.refeicoes.academiaId, user.academiaId))).limit(1)
      : await db.select({ clienteId: schema.planosAlimentares.clienteId })
          .from(schema.refeicaoAlimentos)
          .innerJoin(schema.refeicoes,
            eq(schema.refeicaoAlimentos.refeicaoId, schema.refeicoes.id))
          .innerJoin(schema.planosAlimentares,
            eq(schema.refeicoes.planoId, schema.planosAlimentares.id))
          .where(and(eq(schema.refeicaoAlimentos.id, registroId),
            eq(schema.refeicaoAlimentos.academiaId, user.academiaId))).limit(1);
    if (!dono || dono.clienteId !== clienteId) return false;
  }
  const tabela: any = TABELAS[tipo];
  const condicoes = [
    eq(tabela.id, registroId),
    eq(tabela.academiaId, user.academiaId),
  ];
  if (tipo !== 'alimento' && tipo !== 'refeicao' && tipo !== 'refeicao_alimento') {
    condicoes.push(eq(tabela.clienteId, clienteId));
  }
  if (user.role === 'aluno') condicoes.push(eq(tabela.autorId, user.id));
  const apagados = await db.delete(tabela).where(and(...condicoes)).returning({ id: tabela.id });
  return apagados.length > 0;
}
