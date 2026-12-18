// Fase 2 — Parte B: Cliente Mercado Pago (REST, sem SDK).
//
// Espelha o padrão da Agenda (src/lib/mercadopago.ts): API REST direta
// com fetch, sem instalar o SDK oficial.
//
// Cobrança usada por fluxo:
//   - Pix: POST /v1/payments (payment_method_id "pix") — o QR aparece
//     dentro do nosso fluxo; expira em 30 minutos.
//   - Cartão: POST /preapproval (sem plano e sem card_token) — o
//     pagador autoriza o cartão na página hospedada do MP e o MP passa
//     a debitar a mensalidade todo mês, automaticamente.
//
// Credenciais (nunca em código, nunca em log):
//   MP_ACCESS_TOKEN — token da aplicação (TEST-... para sandbox,
//     APP_USR-... para produção). Sem ele, o pagamento fica indisponível.
//   MP_PUBLIC_KEY — chave pública (reservada p/ uso futuro no front).
//   MP_WEBHOOK_SECRET — segredo p/ validar x-signature do webhook
//     (opcional; sem ele, a validação é o fetch-back na API).
//   MP_PLAN_AMOUNT_CENTS — valor da mensalidade em centavos. O preço
//     da academia AINDA NÃO foi decidido pelo Henrique: sem essa env,
//     a cobrança fica indisponível (não há valor inventado no código).
//   MP_API_BASE_URL — só para testes (aponta p/ um stub local);
//     em produção é sempre https://api.mercadopago.com.

import { createHmac } from 'node:crypto';
import {
  PLAN_CURRENCY,
  PLAN_NAME,
  buildPixChargePayload,
  buildPreapprovalPayload,
  mapMpPaymentStatus,
  type MpPaymentOutcome,
} from './assinatura';

export type { MpPaymentOutcome };

const MP_API_BASE_URL = process.env.MP_API_BASE_URL || 'https://api.mercadopago.com';

export interface MpConfig {
  accessToken: string;
  publicKey: string | null;
  /** true quando o token é de teste (TEST-...) — sandbox, sem cobrança real. */
  isTest: boolean;
}

export function getMpConfig(): MpConfig | null {
  const accessToken = (process.env.MP_ACCESS_TOKEN || '').trim();
  if (!accessToken) return null;
  return {
    accessToken,
    publicKey: (process.env.MP_PUBLIC_KEY || '').trim() || null,
    isTest: accessToken.startsWith('TEST-'),
  };
}

export function isMercadoPagoConfigured(): boolean {
  return getMpConfig() !== null;
}

/** Valor da mensalidade em centavos, ou null quando ainda não definido. */
export function getPlanAmountCents(): number | null {
  const raw = (process.env.MP_PLAN_AMOUNT_CENTS || '').trim();
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

/** Valor da mensalidade em reais decimais, ou null quando não definido. */
export function getPlanAmount(): number | null {
  const cents = getPlanAmountCents();
  return cents === null ? null : cents / 100;
}

/** A cobrança só existe quando há token E preço definido. */
export function isBillingConfigured(): boolean {
  return isMercadoPagoConfigured() && getPlanAmount() !== null;
}

export function getMpAppUrl(): string {
  return (
    process.env.PUBLIC_SITE_URL || 'https://academia.wbmonster.com.br'
  ).replace(/\/$/, '');
}

export class MercadoPagoError extends Error {
  status: number;
  body: string;
  constructor(status: number, body: string) {
    super(`Mercado Pago falhou (${status})`);
    this.status = status;
    this.body = body;
  }
}

async function mpFetch(
  path: string,
  init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
): Promise<Record<string, unknown>> {
  const config = getMpConfig();
  if (!config) {
    throw new MercadoPagoError(0, 'MP_ACCESS_TOKEN não configurado');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.accessToken}`,
  };
  if (init.idempotencyKey) headers['X-Idempotency-Key'] = init.idempotencyKey;

  let response: Response;
  try {
    response = await fetch(`${MP_API_BASE_URL}${path}`, {
      method: init.method || 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch (err) {
    throw new MercadoPagoError(
      0,
      `Falha de rede ao chamar o Mercado Pago: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    // Nunca registrar o token: o corpo do erro não o contém, mas a
    // mensagem é cortada por segurança.
    throw new MercadoPagoError(response.status, text.slice(0, 500));
  }
  return data;
}

// ------------------------------------------------------------
// Pix — cobrança única via /v1/payments
// ------------------------------------------------------------

export interface PixChargeInput {
  amount: number;
  externalReference: string;
  payerEmail: string;
  payerFirstName: string;
  payerLastName: string;
  description?: string;
  /** Minutos até expirar o QR. Padrão: 30. */
  expiresInMinutes?: number;
}

export interface PixChargeResult {
  paymentId: string;
  status: string;
  outcome: MpPaymentOutcome;
  qrCode: string;
  qrCodeBase64: string | null;
  expiresAt: Date;
}

export async function createPixCharge(input: PixChargeInput): Promise<PixChargeResult> {
  const expiresAt = new Date(Date.now() + (input.expiresInMinutes ?? 30) * 60 * 1000);
  const payload = buildPixChargePayload({
    amount: input.amount,
    description: input.description || `${PLAN_NAME} — mensalidade`,
    externalReference: input.externalReference,
    payerEmail: input.payerEmail,
    payerFirstName: input.payerFirstName,
    payerLastName: input.payerLastName,
    expiresAt,
  });

  const data = await mpFetch('/v1/payments', {
    method: 'POST',
    body: payload,
    idempotencyKey: input.externalReference,
  });

  const pointOfInteraction = (data.point_of_interaction || {}) as Record<string, unknown>;
  const transactionData = (pointOfInteraction.transaction_data || {}) as Record<string, unknown>;

  return {
    paymentId: String(data.id),
    status: String(data.status || 'pending'),
    outcome: mapMpPaymentStatus(String(data.status || 'pending')),
    qrCode: String(transactionData.qr_code || ''),
    qrCodeBase64: (transactionData.qr_code_base64 as string | null) || null,
    expiresAt: data.date_of_expiration ? new Date(String(data.date_of_expiration)) : expiresAt,
  };
}

// ------------------------------------------------------------
// Leitura de pagamentos / preapprovals
// ------------------------------------------------------------

export interface MpPayment {
  id: string;
  status: string;
  outcome: MpPaymentOutcome;
  externalReference: string | null;
  transactionAmount: number | null;
  paymentMethodId: string | null;
  dateApproved: Date | null;
}

export async function getMpPayment(paymentId: string): Promise<MpPayment> {
  const data = await mpFetch(`/v1/payments/${encodeURIComponent(paymentId)}`);
  return {
    id: String(data.id),
    status: String(data.status || ''),
    outcome: mapMpPaymentStatus(String(data.status || '')),
    externalReference: (data.external_reference as string | null) || null,
    transactionAmount:
      typeof data.transaction_amount === 'number' ? data.transaction_amount : null,
    paymentMethodId: (data.payment_method_id as string | null) || null,
    dateApproved: data.date_approved ? new Date(String(data.date_approved)) : null,
  };
}

export interface MpPreapproval {
  id: string;
  status: string;
  externalReference: string | null;
  payerEmail: string | null;
  initPoint: string | null;
  nextPaymentDate: Date | null;
}

export interface PreapprovalInput {
  externalReference: string;
  payerEmail: string;
  amount: number;
  reason?: string;
  backUrl?: string;
}

export async function createPreapproval(input: PreapprovalInput): Promise<MpPreapproval> {
  const payload = buildPreapprovalPayload({
    reason: input.reason || PLAN_NAME,
    externalReference: input.externalReference,
    payerEmail: input.payerEmail,
    backUrl: input.backUrl || `${getMpAppUrl()}/app/admin`,
    amount: input.amount,
    currency: PLAN_CURRENCY,
  });

  const data = await mpFetch('/preapproval', {
    method: 'POST',
    body: payload,
    idempotencyKey: input.externalReference,
  });

  return {
    id: String(data.id),
    status: String(data.status || 'pending'),
    externalReference: (data.external_reference as string | null) || null,
    payerEmail: (data.payer_email as string | null) || null,
    initPoint: (data.init_point as string | null) || null,
    nextPaymentDate: data.next_payment_date ? new Date(String(data.next_payment_date)) : null,
  };
}

export async function getMpPreapproval(preapprovalId: string): Promise<MpPreapproval> {
  const data = await mpFetch(`/preapproval/${encodeURIComponent(preapprovalId)}`);
  return {
    id: String(data.id),
    status: String(data.status || ''),
    externalReference: (data.external_reference as string | null) || null,
    payerEmail: (data.payer_email as string | null) || null,
    initPoint: (data.init_point as string | null) || null,
    nextPaymentDate: data.next_payment_date ? new Date(String(data.next_payment_date)) : null,
  };
}

// ------------------------------------------------------------
// Validação do webhook (x-signature, HMAC-SHA256)
// ------------------------------------------------------------

/**
 * Valida o cabeçalho x-signature do Mercado Pago.
 * Formato: `ts=<ts>,v1=<hmac>`; o conteúdo assinado é
 * `id:<data.id>;request-id:<x-request-id>;ts:<ts>`.
 * Sem MP_WEBHOOK_SECRET configurado, devolve true — nesse caso a
 * segurança é o fetch-back: o webhook nunca confia no corpo, e sim
 * no recurso buscado na API com o token.
 */
export function isMpWebhookSignatureValid(
  xSignature: string | null,
  xRequestId: string | null,
  dataId: string,
): boolean {
  const secret = (process.env.MP_WEBHOOK_SECRET || '').trim();
  if (!secret) return true;
  if (!xSignature || !xRequestId) return false;

  const parts = Object.fromEntries(
    xSignature.split(',').map((part) => {
      const [key, ...rest] = part.split('=');
      return [key.trim(), rest.join('=').trim()];
    }),
  );
  const ts = parts['ts'];
  const v1 = parts['v1'];
  if (!ts || !v1) return false;

  const signed = `id:${dataId};request-id:${xRequestId};ts:${ts}`;
  const expected = createHmac('sha256', secret).update(signed).digest('hex');
  return expected === v1;
}
