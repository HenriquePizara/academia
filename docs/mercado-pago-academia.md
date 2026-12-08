# Mercado Pago — Academia WBMonster

Integração desenhada na Fase 2, Parte B, espelhando a Agenda
(`~/portfolio/agenda`, `src/lib/mercadopago.ts` e
`src/lib/subscription-core.ts`). REST direto com fetch, sem SDK.

## Estado atual

- Código pronto: `src/lib/assinatura.ts` (núcleo puro),
  `src/lib/mercadopago.ts` (cliente REST), webhook
  `POST /api/webhooks/mercadopago` e tabela `assinaturas`
  (migration `drizzle/0002_assinaturas.sql`).
- **Nada cobrado de verdade até agora.** Sem credencial e sem preço,
  a cobrança fica indisponível por desenho.

## O que falta para cobrar de verdade

1. **Preço da mensalidade — NÃO DECIDIDO.** Não há valor no código.
   Quando o Henrique decidir, configurar:
   `MP_PLAN_AMOUNT_CENTS=<valor em centavos>` no Dokku
   (`dokku config:set academia MP_PLAN_AMOUNT_CENTS=...`).
2. **Credenciais do Mercado Pago** (mesma conta da Agenda, ou outra
   a definir): no Dokku,
   `dokku config:set academia MP_ACCESS_TOKEN=... MP_PUBLIC_KEY=... MP_WEBHOOK_SECRET=...`
   - `MP_ACCESS_TOKEN`: `TEST-...` (sandbox) ou `APP_USR-...` (produção).
   - `MP_WEBHOOK_SECRET`: opcional; sem ele, a segurança é o fetch-back.
   - Nunca em código, nunca em log, nunca em chat.
3. **Cadastrar o webhook no painel do MP**
   (Your integrations → Webhooks):
   `https://academia.wbmonster.com.br/api/webhooks/mercadopago`
4. **Criar a linha da assinatura** da academia (tabela `assinaturas`,
   referência `academia-<academiaId>`), pela WBMonster — o admin da
   academia não cria a própria cobrança. A partir daí:
   - Pix: `createPixCharge` gera o QR (expira em 30 min).
   - Cartão: `createPreapproval` devolve o `initPoint` (página do MP);
     ao autorizar, o débito mensal passa a ser automático.

## Fluxos

- **Pix:** `POST /v1/payments` (`payment_method_id: pix`).
  Webhook `payment` approved → assinatura ATIVA, próxima cobrança
  em 1 mês. Rejected/cancelled/expired → PENDENTE.
- **Cartão:** `POST /preapproval` (sem plano, sem card_token).
  Webhook `subscription_preapproval` authorized → ATIVA.
  `subscription_authorized_payment` → tratado como pagamento.
- **Segurança do webhook:** o corpo nunca é confiado sozinho —
  o recurso é buscado de volta na API com o token (fetch-back) e,
  se `MP_WEBHOOK_SECRET` existir, o `x-signature` é validado
  (HMAC-SHA256). Notificação repetida do pagamento já ativo devolve
  `already_paid` sem tocar no período.
- **Sem token:** o webhook responde 503 e a assinatura fica PENDENTE.

## Referência externa

Primeira cobrança: `academia-<academiaId>`.
Renovações: `academia-<academiaId>-<AAAAMM>`.
É a join key com o Mercado Pago (ver `assinatura.ts`).

## WhatsApp

Não há envio automático (preferência registrada do Henrique:
WhatsApp só manual). O desenho está em `src/lib/whatsapp.ts`:
só montagem de texto + link `wa.me` no número confirmado
(11) 97672-9229, para o admin ou o personal clicar e enviar.
Falta decidir: coletar o telefone dos usuários (a tabela `users`
não tem telefone) e confirmar os gatilhos — treino novo, lembrete
do dia, pagamento pendente, aluno inativo.
