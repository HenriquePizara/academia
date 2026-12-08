// Fase 2 — Parte B: assinatura mensal da academia (núcleo puro, sem I/O).
//
// Espelha o padrão da Agenda (src/lib/subscription-core.ts): tudo aqui é
// função pura e testável sem banco nem rede. O acesso ao banco vive em
// src/lib/queries.ts; o HTTP do Mercado Pago em src/lib/mercadopago.ts.
//
// PREÇO: não há valor travado no código — o Henrique ainda não decidiu o
// preço da mensalidade da academia. O valor (em centavos) vem da env
// MP_PLAN_AMOUNT_CENTS e é passado como parâmetro; sem ele, a cobrança
// fica indisponível (ver getPlanAmountCents em mercadopago.ts).

export type AssinaturaStatus = 'ATIVA' | 'PENDENTE' | 'VENCIDA' | 'CANCELADA';
export type AssinaturaMetodo = 'PIX' | 'CARTAO';

/** Rótulo em linguagem simples para cada status (nunca só cor). */
export const ASSINATURA_STATUS_LABEL: Record<AssinaturaStatus, string> = {
  ATIVA: 'Ativa',
  PENDENTE: 'Pagamento pendente',
  VENCIDA: 'Cobrança vencida',
  CANCELADA: 'Cancelada',
};

export const ASSINATURA_METODO_LABEL: Record<AssinaturaMetodo, string> = {
  PIX: 'Pix',
  CARTAO: 'Cartão',
};

export const PLAN_NAME = 'Assinatura mensal — Academia WBMonster';
export const PLAN_CURRENCY = 'BRL';

/** Soma meses travando no último dia do mês de destino (31/01 + 1 mês = 28/02). */
export function addMonthsClamped(date: Date, months: number): Date {
  const year = date.getFullYear();
  const month = date.getMonth() + months;
  const day = date.getDate();
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(
    year,
    month,
    Math.min(day, lastDay),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  );
}

/** Próxima cobrança: 1 mês depois da data de referência. */
export function nextBillingDate(from: Date): Date {
  return addMonthsClamped(from, 1);
}

/** "202701" — sufixo mensal da referência externa das renovações. */
export function yearMonthSuffix(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${date.getFullYear()}${month}`;
}

/**
 * Referência externa (join key com o Mercado Pago).
 * Primeira cobrança: `academia-<academiaId>`.
 * Renovações: `academia-<academiaId>-<AAAAMM>`.
 */
export function buildExternalReference(academiaId: string, renewalDate?: Date): string {
  const base = `academia-${academiaId}`;
  return renewalDate ? `${base}-${yearMonthSuffix(renewalDate)}` : base;
}

/** Extrai o id da academia de uma referência externa, ou null. */
export function parseAcademiaIdFromExternalReference(
  externalReference: string | null | undefined,
): string | null {
  if (!externalReference) return null;
  const match = /^academia-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(
    externalReference.trim(),
  );
  return match ? match[1] : null;
}

export type MpPaymentOutcome = 'PAID' | 'PENDING' | 'FAILED' | 'EXPIRED';

/**
 * Status de pagamento do MP (`/v1/payments`) → resultado interno.
 * "in_process" é aguardar (ex.: Pix gerado, análise em curso).
 */
export function mapMpPaymentStatus(status: string | null | undefined): MpPaymentOutcome {
  switch ((status || '').toLowerCase()) {
    case 'approved':
      return 'PAID';
    case 'pending':
    case 'in_process':
    case 'authorized':
      return 'PENDING';
    case 'rejected':
    case 'cancelled':
    case 'refunded':
    case 'charged_back':
      return 'FAILED';
    case 'expired':
      return 'EXPIRED';
    default:
      return 'PENDING';
  }
}

/** Status de preapproval do MP (`/preapproval`) → autorizado ou não. */
export function isMpPreapprovalAuthorized(status: string | null | undefined): boolean {
  return (status || '').toLowerCase() === 'authorized';
}

export interface PixChargePayloadInput {
  amount: number;
  description: string;
  externalReference: string;
  payerEmail: string;
  payerFirstName: string;
  payerLastName: string;
  /** Expiração do QR Pix. Padrão: 30 minutos. */
  expiresAt: Date;
}

/** Corpo do POST /v1/payments para a cobrança Pix da mensalidade. */
export function buildPixChargePayload(input: PixChargePayloadInput): Record<string, unknown> {
  return {
    transaction_amount: input.amount,
    description: input.description,
    payment_method_id: 'pix',
    external_reference: input.externalReference,
    payer: {
      email: input.payerEmail,
      first_name: input.payerFirstName,
      last_name: input.payerLastName,
    },
    date_of_expiration: input.expiresAt.toISOString(),
  };
}

export interface PreapprovalPayloadInput {
  reason: string;
  externalReference: string;
  payerEmail: string;
  backUrl: string;
  amount: number;
  currency: string;
}

/**
 * Corpo do POST /preapproval SEM plano associado e SEM card_token:
 * o pagador autoriza o cartão na página hospedada do MP (init_point)
 * e o MP passa a debitar a mensalidade automaticamente todo mês.
 */
export function buildPreapprovalPayload(input: PreapprovalPayloadInput): Record<string, unknown> {
  return {
    reason: input.reason,
    external_reference: input.externalReference,
    payer_email: input.payerEmail,
    back_url: input.backUrl,
    auto_recurring: {
      frequency: 1,
      frequency_type: 'months',
      transaction_amount: input.amount,
      currency_id: input.currency,
    },
    status: 'pending',
  };
}
