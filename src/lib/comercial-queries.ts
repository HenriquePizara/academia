// Fase 1 comercial — acesso ao banco. Toda query filtra por academiaId.
import { and, desc, eq, sql as dsql } from 'drizzle-orm';
import { db, schema } from '../db/client';
import {
  buildPedidoExternalReference, calcularDescontoCentavos, motivoRecusaCupom,
  normalizarCodigoCupom, totalPedidoCentavos, vigenciaAssinatura,
} from './comercial';

export async function listarProdutos(academiaId: string, somenteAtivos = false) {
  const produtos = await db.select().from(schema.produtos)
    .where(eq(schema.produtos.academiaId, academiaId))
    .orderBy(desc(schema.produtos.createdAt));
  const precos = await db.select().from(schema.precos)
    .where(and(eq(schema.precos.academiaId, academiaId), eq(schema.precos.ativo, true)));
  return produtos
    .filter((p) => !somenteAtivos || p.status === 'ATIVO')
    .map((p) => ({ ...p, precos: precos.filter((pr) => pr.produtoId === p.id) }));
}

export async function criarProdutoComPreco(input: {
  academiaId: string; nome: string; descricao?: string;
  tipo: 'PLANO' | 'EVENTO' | 'AVULSO' | 'SUPLEMENTO';
  status: 'ATIVO' | 'RASCUNHO' | 'INATIVO'; duracaoDias: number; vagas?: number | null;
  valorCentavos: number; parcelasMax: number; recorrente: boolean;
  // Fase F: vitrine da loja da academia.
  categoria?: string | null; imagemUrl?: string | null;
  estoque?: number | null; vitrine?: boolean;
}) {
  const [produto] = await db.insert(schema.produtos).values({
    academiaId: input.academiaId, nome: input.nome.trim(), descricao: input.descricao?.trim() || null,
    tipo: input.tipo, status: input.status, duracaoDias: input.duracaoDias, vagas: input.vagas ?? null,
    categoria: input.categoria?.trim() || null, imagemUrl: input.imagemUrl?.trim() || null,
    estoque: input.estoque ?? null, vitrine: input.vitrine ?? true,
  }).returning();
  const [preco] = await db.insert(schema.precos).values({
    academiaId: input.academiaId, produtoId: produto.id, valorCentavos: input.valorCentavos,
    parcelasMax: input.parcelasMax, recorrente: input.recorrente,
  }).returning();
  return { produto, preco };
}

export async function listarCupons(academiaId: string) {
  return db.select().from(schema.cupons)
    .where(eq(schema.cupons.academiaId, academiaId))
    .orderBy(desc(schema.cupons.createdAt));
}

export async function criarCupom(input: {
  academiaId: string; codigo: string; tipo: 'PERCENTUAL' | 'FIXO'; valor: number;
  validade?: string | null; limiteUsos?: number | null; produtoId?: string | null;
}) {
  const [cupom] = await db.insert(schema.cupons).values({
    academiaId: input.academiaId, codigo: normalizarCodigoCupom(input.codigo), tipo: input.tipo,
    valor: input.valor, validade: input.validade || null, limiteUsos: input.limiteUsos ?? null,
    produtoId: input.produtoId || null,
  }).returning();
  return cupom;
}

export async function getAcademiaPorSlug(slug: string) {
  const [row] = await db.select().from(schema.academias)
    .where(and(eq(schema.academias.slug, slug), eq(schema.academias.ativa, true))).limit(1);
  return row ?? null;
}

export interface CheckoutInput {
  academiaId: string; produtoId: string; precoId?: string;
  nome: string; email: string; telefone?: string;
  metodo: 'PIX' | 'CARTAO'; cupomCodigo?: string;
}

/** Cria carrinho (INICIADO) + pedido PENDENTE com desconto aplicado. */
export async function criarPedidoCheckout(input: CheckoutInput) {
  const [produto] = await db.select().from(schema.produtos)
    .where(and(eq(schema.produtos.id, input.produtoId), eq(schema.produtos.academiaId, input.academiaId),
      eq(schema.produtos.status, 'ATIVO'))).limit(1);
  if (!produto) throw new Error('Produto não encontrado ou inativo nesta academia');

  const precosAtivos = await db.select().from(schema.precos)
    .where(and(eq(schema.precos.produtoId, produto.id), eq(schema.precos.academiaId, input.academiaId),
      eq(schema.precos.ativo, true)));
  const preco = input.precoId ? precosAtivos.find((p) => p.id === input.precoId) : precosAtivos[0];
  if (!preco) throw new Error('Produto sem preço ativo');

  let cupom = null as typeof schema.cupons.$inferSelect | null;
  if (input.cupomCodigo?.trim()) {
    const [row] = await db.select().from(schema.cupons)
      .where(and(eq(schema.cupons.academiaId, input.academiaId),
        eq(schema.cupons.codigo, normalizarCodigoCupom(input.cupomCodigo)))).limit(1);
    if (!row) throw new Error('Cupom não encontrado');
    const motivo = motivoRecusaCupom(row, produto.id, new Date().toISOString().slice(0, 10));
    if (motivo) throw new Error(motivo);
    cupom = row;
  }

  const desconto = calcularDescontoCentavos(preco.valorCentavos, cupom);
  const total = totalPedidoCentavos(preco.valorCentavos, desconto);
  const email = input.email.toLowerCase().trim();

  const [pedido] = await db.insert(schema.pedidos).values({
    academiaId: input.academiaId, produtoId: produto.id, precoId: preco.id,
    cupomId: cupom?.id ?? null, compradorNome: input.nome.trim(), compradorEmail: email,
    compradorTelefone: input.telefone?.trim() || null, metodo: input.metodo,
    valorBrutoCentavos: preco.valorCentavos, descontoCentavos: desconto, valorCentavos: total,
    referenciaExterna: 'pendente',
  }).returning();
  const referencia = buildPedidoExternalReference(pedido.id);
  await db.update(schema.pedidos).set({ referenciaExterna: referencia })
    .where(eq(schema.pedidos.id, pedido.id));

  const [carrinho] = await db.insert(schema.carrinhosAbandonados).values({
    academiaId: input.academiaId, produtoId: produto.id, pedidoId: pedido.id,
    nome: input.nome.trim(), email, telefone: input.telefone?.trim() || null,
    valorCentavos: total, status: 'INICIADO', ultimoPasso: 'checkout_iniciado',
  }).returning();

  return { pedido: { ...pedido, referenciaExterna: referencia }, produto, preco, cupom, carrinho };
}

export async function getPedidoPorReferencia(referenciaExterna: string) {
  const [row] = await db.select().from(schema.pedidos)
    .where(eq(schema.pedidos.referenciaExterna, referenciaExterna)).limit(1);
  return row ?? null;
}

/**
 * Pagamento confirmado (webhook fetch-back): pedido PAGO, carrinho
 * CONVERTIDO, cupom consumido uma vez e aluno criado/vinculado com
 * vigência. Idempotente: pedido já PAGO não consome cupom de novo.
 */
export async function marcarPedidoPago(input: {
  referenciaExterna: string; mpPaymentId?: string; mpPreapprovalId?: string;
}) {
  const pedido = await getPedidoPorReferencia(input.referenciaExterna);
  if (!pedido) return null;
  if (pedido.status === 'PAGO') return { pedido, jaPago: true };

  const [produto] = await db.select().from(schema.produtos)
    .where(eq(schema.produtos.id, pedido.produtoId)).limit(1);
  const vigencia = vigenciaAssinatura(new Date(), produto?.duracaoDias ?? 30);

  let [aluno] = await db.select().from(schema.users)
    .where(and(eq(schema.users.academiaId, pedido.academiaId),
      eq(schema.users.email, pedido.compradorEmail))).limit(1);
  if (!aluno) {
    [aluno] = await db.insert(schema.users).values({
      academiaId: pedido.academiaId, email: pedido.compradorEmail, nome: pedido.compradorNome,
      telefone: pedido.compradorTelefone, role: 'aluno', provider: 'loja',
    }).returning();
  }

  const [atualizado] = await db.update(schema.pedidos).set({
    status: 'PAGO', alunoId: aluno.id,
    mpPaymentId: input.mpPaymentId ?? pedido.mpPaymentId,
    mpPreapprovalId: input.mpPreapprovalId ?? pedido.mpPreapprovalId,
    vigenciaInicio: vigencia.inicioISO, vigenciaFim: vigencia.fimISO,
    pagoEm: new Date(), updatedAt: dsql`now()`,
  }).where(eq(schema.pedidos.id, pedido.id)).returning();

  await db.update(schema.carrinhosAbandonados)
    .set({ status: 'CONVERTIDO', ultimoPasso: 'pago', updatedAt: dsql`now()` })
    .where(eq(schema.carrinhosAbandonados.pedidoId, pedido.id));

  if (pedido.cupomId) {
    await db.update(schema.cupons).set({ usos: dsql`${schema.cupons.usos} + 1` })
      .where(eq(schema.cupons.id, pedido.cupomId));
  }
  return { pedido: atualizado, jaPago: false };
}

export async function marcarPedidoRecusado(referenciaExterna: string, expirado = false) {
  const [row] = await db.update(schema.pedidos)
    .set({ status: expirado ? 'EXPIRADO' : 'RECUSADO', updatedAt: dsql`now()` })
    .where(and(eq(schema.pedidos.referenciaExterna, referenciaExterna),
      eq(schema.pedidos.status, 'PENDENTE'))).returning();
  if (row) {
    await db.update(schema.carrinhosAbandonados)
      .set({ status: 'ABANDONADO', ultimoPasso: expirado ? 'pix_expirado' : 'pagamento_recusado', updatedAt: dsql`now()` })
      .where(eq(schema.carrinhosAbandonados.pedidoId, row.id));
  }
  return row ?? null;
}

export async function listarPedidos(academiaId: string, limite = 50) {
  return db.select({
    id: schema.pedidos.id, status: schema.pedidos.status, metodo: schema.pedidos.metodo,
    compradorNome: schema.pedidos.compradorNome, compradorEmail: schema.pedidos.compradorEmail,
    valorCentavos: schema.pedidos.valorCentavos, descontoCentavos: schema.pedidos.descontoCentavos,
    vigenciaFim: schema.pedidos.vigenciaFim, createdAt: schema.pedidos.createdAt,
    quantidade: schema.pedidos.quantidade, origem: schema.pedidos.origem,
    observacao: schema.pedidos.observacao, alunoId: schema.pedidos.alunoId,
    produtoNome: schema.produtos.nome, produtoTipo: schema.produtos.tipo,
  }).from(schema.pedidos)
    .innerJoin(schema.produtos, eq(schema.produtos.id, schema.pedidos.produtoId))
    .where(eq(schema.pedidos.academiaId, academiaId))
    .orderBy(desc(schema.pedidos.createdAt)).limit(limite);
}

export async function listarCarrinhos(academiaId: string, limite = 50) {
  return db.select().from(schema.carrinhosAbandonados)
    .where(eq(schema.carrinhosAbandonados.academiaId, academiaId))
    .orderBy(desc(schema.carrinhosAbandonados.createdAt)).limit(limite);
}
