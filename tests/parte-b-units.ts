// Testes de unidade (funções puras) da Fase 2 — Parte B.
// Roda com: npx tsx tests/parte-b-units.ts
// Não toca em banco nem rede; sem MP configurado, tudo deve devolver null/false.
import {
  buildExternalReference,
  buildPixChargePayload,
  isMpPreapprovalAuthorized,
  mapMpPaymentStatus,
  nextBillingDate,
  parseAcademiaIdFromExternalReference,
} from '../src/lib/assinatura';
import {
  getMpConfig,
  getPlanAmount,
  getPlanAmountCents,
  isBillingConfigured,
  isMercadoPagoConfigured,
} from '../src/lib/mercadopago';
import {
  WHATSAPP_DISPLAY,
  WHATSAPP_NUMERO,
  buildWhatsAppLink,
  montarMensagemTreinoNovo,
} from '../src/lib/whatsapp';

let pass = 0;
let fail = 0;
function check(nome: string, cond: boolean, detalhe = ''): void {
  if (cond) {
    pass += 1;
    console.log(`ok - ${nome}`);
  } else {
    fail += 1;
    console.log(`FALHOU - ${nome} ${detalhe}`);
  }
}

const academiaId = '00000000-0000-0000-0000-000000000001';
const ref = buildExternalReference(academiaId);
check('referencia externa base', ref === `academia-${academiaId}`, ref);
check(
  'parse da referencia devolve o tenant',
  parseAcademiaIdFromExternalReference(ref) === academiaId,
);
check(
  'referencia de renovacao tem sufixo AAAAMM',
  buildExternalReference(academiaId, new Date('2027-01-15T12:00:00Z')) ===
    `academia-${academiaId}-202701`,
);
check('parse de referencia desconhecida -> null', parseAcademiaIdFromExternalReference('agenda-123') === null);
check('approved -> PAID', mapMpPaymentStatus('approved') === 'PAID');
check('pending -> PENDING', mapMpPaymentStatus('pending') === 'PENDING');
check('rejected -> FAILED', mapMpPaymentStatus('rejected') === 'FAILED');
check('expired -> EXPIRED', mapMpPaymentStatus('expired') === 'EXPIRED');
check('preapproval authorized', isMpPreapprovalAuthorized('authorized') === true);
check('preapproval pending nao autorizado', isMpPreapprovalAuthorized('pending') === false);
check(
  'proxima cobranca soma 1 mes',
  nextBillingDate(new Date('2026-12-08T12:00:00Z')).toISOString().slice(0, 10) === '2027-01-08',
);

const pix = buildPixChargePayload({
  amount: 79.9,
  description: 'Teste',
  externalReference: ref,
  payerEmail: 'a@b.com',
  payerFirstName: 'Ana',
  payerLastName: 'Souza',
  expiresAt: new Date('2026-12-08T12:30:00Z'),
});
check('payload Pix tem payment_method_id pix', pix.payment_method_id === 'pix');
check('payload Pix tem external_reference', pix.external_reference === ref);

check('sem token, getMpConfig -> null', getMpConfig() === null);
check('sem token, MP nao configurado', isMercadoPagoConfigured() === false);
check('sem preco, getPlanAmountCents -> null', getPlanAmountCents() === null);
check('sem preco, getPlanAmount -> null', getPlanAmount() === null);
check('sem token e preco, cobrança indisponivel', isBillingConfigured() === false);

check('numero WhatsApp confirmado', WHATSAPP_NUMERO === '5511976729229');
check('display WhatsApp', WHATSAPP_DISPLAY === '(11) 97672-9229');
const link = buildWhatsAppLink('Olá, teste');
check('link wa.me com numero certo', link.startsWith('https://wa.me/5511976729229?text='));
const msg = montarMensagemTreinoNovo({
  alunoNome: 'Ana',
  treinoNome: 'Treino A',
  personalNome: 'Carlos',
});
check('mensagem treino novo cita aluno e treino', msg.includes('Ana') && msg.includes('Treino A'));

console.log(`\nResultado: ${pass} passaram, ${fail} falharam`);
process.exit(fail > 0 ? 1 : 0);
