import type { APIRoute } from 'astro';
import {
  getMpPayment,
  getMpPreapproval,
  isMercadoPagoConfigured,
  isMpWebhookSignatureValid,
} from '../../../lib/mercadopago';
import {
  isMpPreapprovalAuthorized,
  nextBillingDate,
  parseAcademiaIdFromExternalReference,
} from '../../../lib/assinatura';
import {
  getAssinaturaPorReferenciaExterna,
  marcarAssinaturaPaga,
  marcarAssinaturaPendente,
} from '../../../lib/queries';
import { parsePedidoIdFromExternalReference } from '../../../lib/comercial';
import { marcarPedidoPago, marcarPedidoRecusado } from '../../../lib/comercial-queries';

// Fase 2 — Parte B: webhook do Mercado Pago.
// POST /api/webhooks/mercadopago
// Cadastrar no painel do MP (Your integrations → Webhooks):
//   https://academia.wbmonster.com.br/api/webhooks/mercadopago
//
// Segurança: o corpo NUNCA é confiado sozinho. Para cada notificação,
// o recurso é buscado de volta na API do MP com o token (fetch-back).
// Se MP_WEBHOOK_SECRET estiver configurado, o cabeçalho x-signature
// também é validado (HMAC-SHA256).
//
// Tópicos tratados:
//   - payment → pagamento Pix (ou avulso): approved ativa a assinatura;
//     rejected/cancelled marca pendente; expired marca pendente.
//   - subscription_preapproval → autorização do cartão: authorized
//     ativa a assinatura (débito automático mensal passa a valer);
//     cancelled/paused marca pendente.
//   - subscription_authorized_payment → cobrança mensal do cartão:
//     tratado como pagamento (mesmo caminho do tópico payment).
//   - merchant_order → ignorado: o MP sempre envia também a
//     notificação payment do mesmo pagamento, que já é tratada.
// Tudo idempotente: notificação repetida do pagamento já ativo
// devolve already_paid sem tocar no período.
//
// Sem MP_ACCESS_TOKEN configurado, responde 503 — a assinatura fica
// pendente e nada é cobrado (o preço também ainda não foi decidido).

interface MpNotification {
  type?: string;
  topic?: string;
  data?: { id?: string | number };
  id?: string | number;
}

async function handlePaymentNotification(
  paymentId: string,
): Promise<{ status: string; academiaId?: string }> {
  let payment;
  try {
    payment = await getMpPayment(paymentId);
  } catch (err) {
    console.error(`[Webhook MP] Pagamento ${paymentId} não encontrado na API:`, err);
    return { status: 'payment_not_found' };
  }

  // Pedido da loja (Fase 1 comercial): referencia pedido-<uuid>.
  if (parsePedidoIdFromExternalReference(payment.externalReference)) {
    if (payment.outcome === 'PAID') {
      const res = await marcarPedidoPago({ referenciaExterna: payment.externalReference!, mpPaymentId: payment.id });
      return { status: res?.jaPago ? 'already_paid' : 'pedido_ativado' };
    }
    if (payment.outcome === 'FAILED' || payment.outcome === 'EXPIRED') {
      await marcarPedidoRecusado(payment.externalReference!, payment.outcome === 'EXPIRED');
      return { status: 'pedido_recusado' };
    }
    return { status: 'pending' };
  }

  const academiaId = parseAcademiaIdFromExternalReference(payment.externalReference);
  if (!academiaId) {
    console.warn(
      `[Webhook MP] Pagamento ${paymentId} sem referência externa conhecida (${payment.externalReference}).`,
    );
    return { status: 'unknown_reference' };
  }

  const assinatura = await getAssinaturaPorReferenciaExterna(payment.externalReference!);
  if (!assinatura) {
    console.warn(`[Webhook MP] Assinatura ${payment.externalReference} não encontrada.`);
    return { status: 'subscription_not_found' };
  }

  if (payment.outcome === 'PAID') {
    if (assinatura.status === 'ATIVA' && assinatura.mpPaymentId === payment.id) {
      return { status: 'already_paid', academiaId };
    }
    await marcarAssinaturaPaga({
      referenciaExterna: payment.externalReference!,
      mpPaymentId: payment.id,
      proximaCobranca: nextBillingDate(new Date()).toISOString().slice(0, 10),
    });
    console.log(`[Webhook MP] Assinatura ${academiaId} ATIVA via pagamento ${payment.id}.`);
    return { status: 'activated', academiaId };
  }

  if (payment.outcome === 'FAILED' || payment.outcome === 'EXPIRED') {
    await marcarAssinaturaPendente({ referenciaExterna: payment.externalReference! });
    return { status: 'payment_failed', academiaId };
  }

  return { status: 'pending', academiaId };
}

async function handlePreapprovalNotification(
  preapprovalId: string,
): Promise<{ status: string; academiaId?: string }> {
  let preapproval;
  try {
    preapproval = await getMpPreapproval(preapprovalId);
  } catch (err) {
    console.error(`[Webhook MP] Preapproval ${preapprovalId} não encontrado na API:`, err);
    return { status: 'preapproval_not_found' };
  }

  if (parsePedidoIdFromExternalReference(preapproval.externalReference)) {
    if (isMpPreapprovalAuthorized(preapproval.status)) {
      const res = await marcarPedidoPago({ referenciaExterna: preapproval.externalReference!, mpPreapprovalId: preapproval.id });
      return { status: res?.jaPago ? 'already_paid' : 'pedido_ativado' };
    }
    await marcarPedidoRecusado(preapproval.externalReference!);
    return { status: 'pedido_recusado' };
  }

  const academiaId = parseAcademiaIdFromExternalReference(preapproval.externalReference);
  if (!academiaId) {
    return { status: 'unknown_reference' };
  }

  const assinatura = await getAssinaturaPorReferenciaExterna(preapproval.externalReference!);
  if (!assinatura) {
    return { status: 'subscription_not_found' };
  }

  if (isMpPreapprovalAuthorized(preapproval.status)) {
    if (assinatura.status === 'ATIVA' && assinatura.mpPreapprovalId === preapproval.id) {
      return { status: 'already_paid', academiaId };
    }
    await marcarAssinaturaPaga({
      referenciaExterna: preapproval.externalReference!,
      mpPreapprovalId: preapproval.id,
      proximaCobranca: nextBillingDate(new Date()).toISOString().slice(0, 10),
    });
    return { status: 'activated', academiaId };
  }

  await marcarAssinaturaPendente({ referenciaExterna: preapproval.externalReference! });
  return { status: 'preapproval_not_authorized', academiaId };
}

export const POST: APIRoute = async ({ request }) => {
  if (!isMercadoPagoConfigured()) {
    return Response.json({ error: 'Mercado Pago não configurado' }, { status: 503 });
  }

  let body: MpNotification;
  try {
    body = (await request.json()) as MpNotification;
  } catch {
    return Response.json({ error: 'Corpo inválido' }, { status: 400 });
  }

  const topic = body.type ?? body.topic ?? '';
  const dataId = String(body.data?.id ?? body.id ?? '');
  if (!dataId) {
    return Response.json({ error: 'Notificação sem id' }, { status: 400 });
  }

  const xSignature = request.headers.get('x-signature');
  const xRequestId = request.headers.get('x-request-id');
  if (!isMpWebhookSignatureValid(xSignature, xRequestId, dataId)) {
    return Response.json({ error: 'Assinatura do webhook inválida' }, { status: 401 });
  }

  if (topic === 'payment' || topic === 'subscription_authorized_payment') {
    const result = await handlePaymentNotification(dataId);
    return Response.json(result);
  }

  if (topic === 'subscription_preapproval') {
    const result = await handlePreapprovalNotification(dataId);
    return Response.json(result);
  }

  if (topic === 'merchant_order') {
    // O MP envia também a notificação `payment` do mesmo pagamento.
    return Response.json({ status: 'ignored' });
  }

  return Response.json({ status: 'ignored' });
};
