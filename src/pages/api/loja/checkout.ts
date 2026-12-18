import type { APIRoute } from 'astro';
import { z } from 'zod';
import { criarPedidoCheckout, getAcademiaPorSlug } from '../../../lib/comercial-queries';
import { createPixCharge, createPreapproval, getMpAppUrl, isMercadoPagoConfigured } from '../../../lib/mercadopago';
import {
  RATE_LIMITS, chaveCheckout, normalizarIp, rateLimiter, respostaRateLimit,
} from '../../../lib/rate-limit';

const Schema = z.object({
  slug: z.string().min(1).max(100),
  produtoId: z.string().uuid(),
  precoId: z.string().uuid().optional(),
  nome: z.string().min(2).max(255),
  email: z.string().email(),
  telefone: z.string().max(32).optional(),
  metodo: z.enum(['PIX', 'CARTAO']),
  cupomCodigo: z.string().max(64).optional(),
});

// Checkout público da loja: cria carrinho + pedido e cobra no Mercado
// Pago (Pix com QR ou cartão recorrente via preapproval). Sem
// MP_ACCESS_TOKEN, pedido/carrinho ficam registrados e responde 503.
export const POST: APIRoute = async ({ request, clientAddress }) => {
  // Rate limit (QA 18/12): checkout público cria pedido/carrinho, então
  // limita por IP antes de qualquer escrita ou chamada ao provedor.
  const limite = rateLimiter.consume(
    chaveCheckout(normalizarIp(clientAddress)),
    RATE_LIMITS.checkout.limit,
    RATE_LIMITS.checkout.windowMs,
  );
  if (!limite.allowed) return respostaRateLimit(limite.retryAfterSeconds);

  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.errors[0]?.message ?? 'Dados inválidos' }, { status: 400 });
  const academia = await getAcademiaPorSlug(parsed.data.slug);
  if (!academia) return Response.json({ error: 'Academia não encontrada' }, { status: 404 });

  let criado;
  try {
    criado = await criarPedidoCheckout({ ...parsed.data, academiaId: academia.id });
  } catch (err: any) {
    return Response.json({ error: err.message || 'Erro no checkout' }, { status: 400 });
  }
  const { pedido, produto } = criado;
  const valor = pedido.valorCentavos / 100;

  if (!isMercadoPagoConfigured()) {
    return Response.json({
      error: 'Pagamento indisponível: Mercado Pago ainda não configurado (MP_ACCESS_TOKEN). Pedido registrado como pendente.',
      pedidoId: pedido.id, status: pedido.status, valorCentavos: pedido.valorCentavos,
    }, { status: 503 });
  }

  try {
    if (parsed.data.metodo === 'PIX') {
      const [first, ...rest] = parsed.data.nome.trim().split(/\s+/);
      const pix = await createPixCharge({
        amount: valor, externalReference: pedido.referenciaExterna,
        payerEmail: pedido.compradorEmail, payerFirstName: first,
        payerLastName: rest.join(' ') || first, description: produto.nome,
      });
      return Response.json({
        pedidoId: pedido.id, metodo: 'PIX', valorCentavos: pedido.valorCentavos,
        descontoCentavos: pedido.descontoCentavos, qrCode: pix.qrCode,
        qrCodeBase64: pix.qrCodeBase64, expiraEm: pix.expiresAt.toISOString(),
      });
    }
    const pre = await createPreapproval({
      externalReference: pedido.referenciaExterna, payerEmail: pedido.compradorEmail,
      amount: valor, reason: produto.nome,
      backUrl: `${getMpAppUrl()}/loja/${parsed.data.slug}`,
    });
    return Response.json({
      pedidoId: pedido.id, metodo: 'CARTAO', valorCentavos: pedido.valorCentavos,
      descontoCentavos: pedido.descontoCentavos, initPoint: pre.initPoint,
    });
  } catch (err: any) {
    return Response.json({
      error: 'Falha ao gerar cobrança no Mercado Pago. Pedido registrado como pendente.',
      pedidoId: pedido.id,
    }, { status: 502 });
  }
};
