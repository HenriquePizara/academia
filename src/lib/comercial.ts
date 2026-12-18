// Fase 1 comercial — núcleo puro (sem I/O), testável sem banco/rede.
export type CupomTipo = 'PERCENTUAL' | 'FIXO';

export function normalizarCodigoCupom(codigo: string): string {
  return codigo.trim().toUpperCase().replace(/\s+/g, '');
}

export interface CupomAplicavel {
  tipo: CupomTipo;
  valor: number;
  validade?: string | null;
  limiteUsos?: number | null;
  usos: number;
  ativo: boolean;
  produtoId?: string | null;
}

/** Motivo de recusa do cupom, ou null quando pode aplicar. */
export function motivoRecusaCupom(
  cupom: CupomAplicavel,
  produtoId: string,
  hojeISO: string,
): string | null {
  if (!cupom.ativo) return 'Cupom inativo';
  if (cupom.validade && cupom.validade < hojeISO) return 'Cupom vencido';
  if (cupom.limiteUsos !== null && cupom.limiteUsos !== undefined && cupom.usos >= cupom.limiteUsos)
    return 'Cupom esgotado';
  if (cupom.produtoId && cupom.produtoId !== produtoId) return 'Cupom não vale para este produto';
  return null;
}

/** Desconto em centavos, nunca maior que o valor bruto nem negativo. */
export function calcularDescontoCentavos(
  valorBrutoCentavos: number,
  cupom: Pick<CupomAplicavel, 'tipo' | 'valor'> | null,
): number {
  if (!cupom || valorBrutoCentavos <= 0) return 0;
  const bruto =
    cupom.tipo === 'PERCENTUAL'
      ? Math.round((valorBrutoCentavos * Math.min(100, Math.max(0, cupom.valor))) / 100)
      : Math.max(0, cupom.valor);
  return Math.min(valorBrutoCentavos, bruto);
}

export function totalPedidoCentavos(valorBrutoCentavos: number, descontoCentavos: number): number {
  return Math.max(0, valorBrutoCentavos - descontoCentavos);
}

/** Referência externa do pedido no Mercado Pago: pedido-<uuid>. */
export function buildPedidoExternalReference(pedidoId: string): string {
  return `pedido-${pedidoId}`;
}

export function parsePedidoIdFromExternalReference(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const m = /^pedido-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(ref.trim());
  return m ? m[1] : null;
}

/** Vigência da assinatura vendida: início hoje, fim hoje + duracaoDias. */
export function vigenciaAssinatura(inicio: Date, duracaoDias: number): { inicioISO: string; fimISO: string } {
  const fim = new Date(inicio);
  fim.setDate(fim.getDate() + Math.max(1, duracaoDias));
  return { inicioISO: inicio.toISOString().slice(0, 10), fimISO: fim.toISOString().slice(0, 10) };
}

export function formatarReais(centavos: number): string {
  return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Carrinho iniciado há mais de X minutos sem converter = abandonado. */
export function carrinhoAbandonado(criadoEm: Date, agora: Date, minutos = 60): boolean {
  return agora.getTime() - criadoEm.getTime() > minutos * 60 * 1000;
}
