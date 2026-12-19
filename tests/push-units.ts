// Uso: npx tsx tests/push-units.ts
import {
  hostPushPermitido, linkInternoSeguro, montarPayloadPush,
  resolverConfigVapid, subscriptionExpirada, validarSubscription,
} from '../src/lib/push';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

const p256dh = 'B'.repeat(87);
const auth = 'a'.repeat(22);
const valida = validarSubscription({
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
  keys: { p256dh, auth },
});
check('subscription FCM válida', valida.ok);
check('subscription Mozilla válida', validarSubscription({
  endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/xyz',
  keys: { p256dh, auth },
}).ok);
check('endpoint http recusado', !validarSubscription({
  endpoint: 'http://fcm.googleapis.com/fcm/send/abc', keys: { p256dh, auth },
}).ok);
check('host desconhecido recusado (SSRF)', !validarSubscription({
  endpoint: 'https://evil.example.com/push', keys: { p256dh, auth },
}).ok);
check('host parecido recusado', !hostPushPermitido('fcm.googleapis.com.evil.com'));
check('subdomínio apple permitido', hostPushPermitido('web.push.apple.com'));
check('sem chaves recusado', !validarSubscription({
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: {},
}).ok);
check('chave curta recusada', !validarSubscription({
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: 'curta', auth },
}).ok);

check('link interno ok', linkInternoSeguro('/app/comunicacao') === '/app/comunicacao');
check('link externo vira padrão', linkInternoSeguro('https://evil.com') === '/app/comunicacao');
check('link // vira padrão', linkInternoSeguro('//evil.com') === '/app/comunicacao');
check('link null vira padrão', linkInternoSeguro(null) === '/app/comunicacao');

const payload = montarPayloadPush('Nova mensagem', 'Oi!', '/app/comunicacao', 'MENSAGEM');
check('payload monta título/texto/link/tag',
  payload.titulo === 'Nova mensagem' && payload.texto === 'Oi!'
  && payload.link === '/app/comunicacao' && payload.tag === 'academia-mensagem');
check('payload trunca título longo',
  montarPayloadPush('x'.repeat(300), null, null).titulo.length === 120);

check('sem VAPID retorna null', resolverConfigVapid({}) === null);
check('VAPID incompleto retorna null',
  resolverConfigVapid({ VAPID_PUBLIC_KEY: p256dh }) === null);
const cfg = resolverConfigVapid({
  VAPID_PUBLIC_KEY: p256dh, VAPID_PRIVATE_KEY: 'p'.repeat(43),
});
check('VAPID válido com subject padrão', cfg !== null && cfg.subject.startsWith('https://'));
check('VAPID subject mailto respeitado', resolverConfigVapid({
  VAPID_PUBLIC_KEY: p256dh, VAPID_PRIVATE_KEY: 'p'.repeat(43),
  VAPID_SUBJECT: 'mailto:contato@wbmonster.com.br',
})?.subject === 'mailto:contato@wbmonster.com.br');

check('410 é expirada', subscriptionExpirada(410));
check('404 é expirada', subscriptionExpirada(404));
check('500 não é expirada', !subscriptionExpirada(500));
check('sem status não é expirada', !subscriptionExpirada(undefined));

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
