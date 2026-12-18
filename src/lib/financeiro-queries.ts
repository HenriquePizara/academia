// Fase 6 financeiro — acesso ao banco. Toda query filtra por academiaId.
// Permissões: admin = financeiro completo do tenant; personal vê/lança só
// dos clientes visíveis pra ele (regra do CRM) e solicita saque, mas NÃO
// aprova; aluno só vê as cobranças/transações dele e não lança nada.
// Saque/contestação são registro interno: nenhum dinheiro se move, nenhuma
// API de pagamento é chamada. Pedidos/assinaturas entram só como leitura
// (fonte de verdade do checkout continua neles, sem duplicar no livro).
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { clienteDoAluno, clienteVisivel, type PrescricaoUser } from './prescricao-queries';
import {
  ehInadimplente, hojeISO, isContestacaoStatus, isSaqueStatus, parseMes,
  porCategoria, porCliente, resumoFinanceiro, transicaoValida,
  validarContestacao, validarSaque, validarTransacao, type FinanceiroTipo,
} from './financeiro';

export type FinanceiroUser = PrescricaoUser & { nome?: string };
type Dados = Record<string, any>;

async function clientesVisiveis(user: FinanceiroUser) {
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

/** IDs de cliente que o usuário pode ver no financeiro (null = todos). */
async function escopoClientes(user: FinanceiroUser): Promise<Set<string> | null> {
  if (user.role === 'admin') return null;
  if (user.role === 'aluno') {
    const cliente = await clienteDoAluno(user);
    return new Set(cliente ? [cliente.id] : []);
  }
  const clientes = await clientesVisiveis(user);
  return new Set(clientes.map((c) => c.id));
}

const noEscopo = (escopo: Set<string> | null, clienteId: string | null) =>
  escopo === null || (clienteId !== null && escopo.has(clienteId));

export async function getFinanceiro(user: FinanceiroUser, mesBruto?: unknown) {
  const acad = user.academiaId;
  const mes = parseMes(mesBruto);
  const escopo = await escopoClientes(user);
  const clienteAluno = user.role === 'aluno' ? await clienteDoAluno(user) : null;

  const [todasTransacoes, clientes, todosSaques, todasContestacoes] = await Promise.all([
    db.select().from(schema.transacoesFinanceiras)
      .where(eq(schema.transacoesFinanceiras.academiaId, acad))
      .orderBy(desc(schema.transacoesFinanceiras.vencimento), desc(schema.transacoesFinanceiras.createdAt))
      .limit(500),
    db.select({ id: schema.clientes.id, nome: schema.clientes.nome })
      .from(schema.clientes).where(eq(schema.clientes.academiaId, acad)),
    db.select().from(schema.solicitacoesSaque)
      .where(eq(schema.solicitacoesSaque.academiaId, acad))
      .orderBy(desc(schema.solicitacoesSaque.createdAt)).limit(100),
    db.select().from(schema.contestacoes)
      .where(eq(schema.contestacoes.academiaId, acad))
      .orderBy(desc(schema.contestacoes.createdAt)).limit(100),
  ]);
  const nomePorId = new Map(clientes.map((c) => [c.id, c.nome]));
  const hoje = hojeISO();
  const transacoes = todasTransacoes
    .filter((t) => noEscopo(escopo, t.clienteId))
    .map((t) => ({
      ...t,
      clienteNome: t.clienteId ? (nomePorId.get(t.clienteId) ?? 'Cliente') : null,
      inadimplente: ehInadimplente(t, hoje),
    }));
  const saques = user.role === 'aluno'
    ? []
    : todosSaques.filter((s) => user.role === 'admin' || s.solicitanteId === user.id);
  const contestacoes = todasContestacoes
    .filter((c) => noEscopo(escopo, c.clienteId)
      || (user.role === 'personal' && c.autorId === user.id))
    .map((c) => ({
      ...c,
      clienteNome: c.clienteId ? (nomePorId.get(c.clienteId) ?? 'Cliente') : null,
    }));

  // Leitura de pedidos/assinaturas (sem duplicar no livro): admin vê os do
  // tenant, aluno só os pedidos dele, personal não vê checkout alheio.
  let pedidos: any[] = [];
  let assinaturas: any[] = [];
  if (user.role === 'admin') {
    [pedidos, assinaturas] = await Promise.all([
      db.select().from(schema.pedidos)
        .where(eq(schema.pedidos.academiaId, acad))
        .orderBy(desc(schema.pedidos.createdAt)).limit(50),
      db.select().from(schema.assinaturas)
        .where(eq(schema.assinaturas.academiaId, acad))
        .orderBy(desc(schema.assinaturas.createdAt)).limit(50),
    ]);
  } else if (user.role === 'aluno') {
    pedidos = await db.select().from(schema.pedidos)
      .where(and(eq(schema.pedidos.academiaId, acad), eq(schema.pedidos.alunoId, user.id)))
      .orderBy(desc(schema.pedidos.createdAt)).limit(50);
  }

  return {
    mes,
    clienteId: clienteAluno?.id ?? null,
    clientes: user.role === 'aluno' ? [] : await clientesVisiveis(user),
    transacoes,
    inadimplentes: transacoes.filter((t) => t.inadimplente),
    relatorio: resumoFinanceiro(transacoes, mes, hoje),
    porCategoria: porCategoria(transacoes),
    porCliente: porCliente(transacoes),
    saques,
    contestacoes,
    pedidos,
    assinaturas,
    // Declarado na tela: sem credencial MP, checkout não cobra e saque é
    // só solicitação/aprovação interna.
    mercadoPagoConfigurado: false,
  };
}

async function pedidoDoTenant(user: FinanceiroUser, pedidoId: unknown) {
  if (!pedidoId) return null;
  const [row] = await db.select().from(schema.pedidos)
    .where(and(eq(schema.pedidos.id, String(pedidoId)),
      eq(schema.pedidos.academiaId, user.academiaId))).limit(1);
  return row ?? null;
}

async function assinaturaDoTenant(user: FinanceiroUser, assinaturaId: unknown) {
  if (!assinaturaId) return null;
  const [row] = await db.select().from(schema.assinaturas)
    .where(and(eq(schema.assinaturas.id, String(assinaturaId)),
      eq(schema.assinaturas.academiaId, user.academiaId))).limit(1);
  return row ?? null;
}

async function transacaoVisivel(user: FinanceiroUser, id: unknown) {
  if (!id) return null;
  const [row] = await db.select().from(schema.transacoesFinanceiras)
    .where(and(eq(schema.transacoesFinanceiras.id, String(id)),
      eq(schema.transacoesFinanceiras.academiaId, user.academiaId))).limit(1);
  if (!row) return null;
  const escopo = await escopoClientes(user);
  return noEscopo(escopo, row.clienteId) ? row : null;
}

function exigirTreinador(user: FinanceiroUser) {
  if (user.role === 'aluno') throw new Error('Aluno não lança nem altera o financeiro');
}

export async function criarFinanceiro(
  user: FinanceiroUser, tipo: FinanceiroTipo, d: Dados,
): Promise<any> {
  exigirTreinador(user);
  const acad = user.academiaId;

  switch (tipo) {
    case 'transacao':
    case 'cobranca': {
      const validado = validarTransacao(d, tipo === 'cobranca');
      if (!validado.ok) throw new Error(validado.erro);
      let clienteId: string | null = d.clienteId ? String(d.clienteId) : null;
      if (tipo === 'cobranca' && !clienteId) {
        throw new Error('Cobrança/mensalidade precisa de um cliente');
      }
      if (user.role === 'personal' && !clienteId) {
        throw new Error('Personal só lança financeiro de cliente dele');
      }
      if (clienteId && !(await clienteVisivel(user, clienteId))) return null;
      const pedido = d.pedidoId ? await pedidoDoTenant(user, d.pedidoId) : null;
      if (d.pedidoId && !pedido) return null;
      const assinatura = d.assinaturaId
        ? await assinaturaDoTenant(user, d.assinaturaId) : null;
      if (d.assinaturaId && !assinatura) return null;
      const [row] = await db.insert(schema.transacoesFinanceiras).values({
        academiaId: acad, clienteId, autorId: user.id,
        pedidoId: pedido?.id ?? null, assinaturaId: assinatura?.id ?? null,
        ...validado.dados,
      } as any).returning();
      return row;
    }

    case 'marcar_paga':
    case 'cancelar_transacao':
    case 'estornar_transacao': {
      const atual = await transacaoVisivel(user, d.transacaoId ?? d.id);
      if (!atual) return null;
      const para = tipo === 'marcar_paga' ? 'PAGO'
        : tipo === 'cancelar_transacao' ? 'CANCELADO' : 'ESTORNADO';
      if (!transicaoValida('transacao', atual.status, para)) {
        throw new Error(`Transação ${atual.status} não pode virar ${para}`);
      }
      const [row] = await db.update(schema.transacoesFinanceiras)
        .set({
          status: para as any,
          pagoEm: para === 'PAGO' ? hojeISO() : atual.pagoEm,
          metodo: d.metodo ?? atual.metodo,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.transacoesFinanceiras.id, atual.id),
          eq(schema.transacoesFinanceiras.academiaId, acad)))
        .returning();
      return row;
    }

    case 'saque': {
      const validado = validarSaque(d);
      if (!validado.ok) throw new Error(validado.erro);
      const [row] = await db.insert(schema.solicitacoesSaque).values({
        academiaId: acad, solicitanteId: user.id, ...validado.dados,
      }).returning();
      return row;
    }

    case 'decidir_saque': {
      if (user.role !== 'admin') {
        throw new Error('Só o admin aprova, recusa ou marca saque como pago');
      }
      if (!isSaqueStatus(d.status)) throw new Error('Status de saque inválido');
      const [atual] = await db.select().from(schema.solicitacoesSaque)
        .where(and(eq(schema.solicitacoesSaque.id, String(d.saqueId ?? d.id ?? '')),
          eq(schema.solicitacoesSaque.academiaId, acad))).limit(1);
      if (!atual) return null;
      if (!transicaoValida('saque', atual.status, d.status)) {
        throw new Error(`Saque ${atual.status} não pode virar ${d.status}`);
      }
      const [row] = await db.update(schema.solicitacoesSaque)
        .set({
          status: d.status, aprovadorId: user.id, decididoEm: new Date(),
          observacoes: d.observacoes ?? atual.observacoes, updatedAt: new Date(),
        })
        .where(and(eq(schema.solicitacoesSaque.id, atual.id),
          eq(schema.solicitacoesSaque.academiaId, acad)))
        .returning();
      return row;
    }

    case 'contestacao': {
      const validado = validarContestacao(d);
      if (!validado.ok) throw new Error(validado.erro);
      const transacao = d.transacaoId
        ? await transacaoVisivel(user, d.transacaoId) : null;
      if (d.transacaoId && !transacao) return null;
      const pedido = d.pedidoId ? await pedidoDoTenant(user, d.pedidoId) : null;
      if (d.pedidoId && !pedido) return null;
      if (user.role === 'personal' && pedido && !transacao && !d.clienteId) {
        throw new Error('Personal só registra contestação de cliente dele');
      }
      let clienteId: string | null = d.clienteId
        ? String(d.clienteId) : (transacao?.clienteId ?? null);
      if (clienteId && !(await clienteVisivel(user, clienteId))) return null;
      if (user.role === 'personal' && !clienteId) {
        throw new Error('Personal só registra contestação de cliente dele');
      }
      const [row] = await db.insert(schema.contestacoes).values({
        academiaId: acad, transacaoId: transacao?.id ?? null,
        pedidoId: pedido?.id ?? null, clienteId, autorId: user.id,
        ...validado.dados,
      } as any).returning();
      return row;
    }

    case 'atualizar_contestacao': {
      if (!isContestacaoStatus(d.status)) {
        throw new Error('Status de contestação inválido');
      }
      const [atual] = await db.select().from(schema.contestacoes)
        .where(and(eq(schema.contestacoes.id, String(d.contestacaoId ?? d.id ?? '')),
          eq(schema.contestacoes.academiaId, acad))).limit(1);
      if (!atual) return null;
      const escopo = await escopoClientes(user);
      if (!noEscopo(escopo, atual.clienteId) && atual.autorId !== user.id) return null;
      if (!transicaoValida('contestacao', atual.status, d.status)) {
        throw new Error(`Contestação ${atual.status} não pode virar ${d.status}`);
      }
      const fechada = d.status === 'GANHA' || d.status === 'PERDIDA';
      const [row] = await db.update(schema.contestacoes)
        .set({
          status: d.status,
          resolvidaEm: fechada ? new Date() : atual.resolvidaEm,
          observacoes: d.observacoes ?? atual.observacoes, updatedAt: new Date(),
        })
        .where(and(eq(schema.contestacoes.id, atual.id),
          eq(schema.contestacoes.academiaId, acad)))
        .returning();
      return row;
    }

    default:
      throw new Error('Tipo financeiro inválido');
  }
}

/** Exclusão só de registro ainda aberto (fechado se cancela/estorna). */
export async function excluirFinanceiro(
  user: FinanceiroUser, tipo: string, registroId: string,
): Promise<boolean> {
  exigirTreinador(user);
  const acad = user.academiaId;
  if (tipo === 'transacao') {
    const atual = await transacaoVisivel(user, registroId);
    if (!atual || atual.status !== 'PENDENTE') return false;
    await db.delete(schema.transacoesFinanceiras)
      .where(and(eq(schema.transacoesFinanceiras.id, registroId),
        eq(schema.transacoesFinanceiras.academiaId, acad)));
    return true;
  }
  if (tipo === 'saque') {
    const [atual] = await db.select().from(schema.solicitacoesSaque)
      .where(and(eq(schema.solicitacoesSaque.id, registroId),
        eq(schema.solicitacoesSaque.academiaId, acad))).limit(1);
    if (!atual || atual.status !== 'SOLICITADA') return false;
    if (user.role !== 'admin' && atual.solicitanteId !== user.id) return false;
    await db.delete(schema.solicitacoesSaque)
      .where(and(eq(schema.solicitacoesSaque.id, registroId),
        eq(schema.solicitacoesSaque.academiaId, acad)));
    return true;
  }
  if (tipo === 'contestacao') {
    const [atual] = await db.select().from(schema.contestacoes)
      .where(and(eq(schema.contestacoes.id, registroId),
        eq(schema.contestacoes.academiaId, acad))).limit(1);
    if (!atual || atual.status !== 'ABERTA') return false;
    const escopo = await escopoClientes(user);
    if (!noEscopo(escopo, atual.clienteId) && atual.autorId !== user.id) return false;
    await db.delete(schema.contestacoes)
      .where(and(eq(schema.contestacoes.id, registroId),
        eq(schema.contestacoes.academiaId, acad)));
    return true;
  }
  return false;
}
