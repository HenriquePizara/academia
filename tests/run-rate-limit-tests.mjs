// Uso: BASE=http://127.0.0.1:3210 node tests/run-rate-limit-tests.mjs
// Contra servidor descartável local. Usa um IP de teste único via
// X-Forwarded-For (Host localhost é domínio permitido no Astro; em
// produção o nginx do Dokku sobrescreve esse header com o IP real, então
// não é forjável lá) para não colidir com cotas de outras suítes.
// Nunca rodar contra produção.
const BASE = process.env.BASE || 'http://127.0.0.1:3210';
if (!/127\.0\.0\.1|localhost/.test(BASE)) {
  console.error('Recusando: este teste só roda contra localhost descartável.');
  process.exit(2);
}
let pass = 0, fail = 0;
function check(nome, cond, extra = '') {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome} ${extra}`); }
}
const IP_TESTE = `198.51.100.${1 + Math.floor(Math.random() * 250)}`;
async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': IP_TESTE },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, retryAfter: res.headers.get('retry-after'), json };
}

const email = `rate-limit-${Date.now()}@exemplo.invalid`;

// Login: abaixo do limite responde 401 (credencial inválida), não 429.
let ultimo;
for (let i = 0; i < 20; i++) {
  ultimo = await post('/api/auth/login', { email, senha: 'errada' });
  if (ultimo.status !== 401) break;
}
check('login 20 tentativas abaixo/no limite = 401', ultimo.status === 401, `status=${ultimo.status}`);
const loginBloqueado = await post('/api/auth/login', { email, senha: 'errada' });
check('login 21a tentativa = 429', loginBloqueado.status === 429, `status=${loginBloqueado.status}`);
check('429 login traz Retry-After', Number(loginBloqueado.retryAfter) > 0);
check('429 login mensagem genérica', String(loginBloqueado.json.error || '').includes('Muitas tentativas'));
// Outra conta do mesmo IP não é bloqueada pela cota da conta.
const outraConta = await post('/api/auth/login', { email: `outra-${Date.now()}@exemplo.invalid`, senha: 'errada' });
check('outra conta mesmo IP nao bloqueada', outraConta.status === 401, `status=${outraConta.status}`);

// Registro: corpo inválido conta tentativa (400) até o limite, depois 429.
let reg;
for (let i = 0; i < 10; i++) {
  reg = await post('/api/auth/register', { nome: 'X' });
  if (reg.status !== 400) break;
}
check('registro 10 tentativas = 400', reg.status === 400, `status=${reg.status}`);
const regBloqueado = await post('/api/auth/register', { nome: 'X' });
check('registro 11a tentativa = 429', regBloqueado.status === 429, `status=${regBloqueado.status}`);
check('429 registro traz Retry-After', Number(regBloqueado.retryAfter) > 0);

// Checkout: idem, 30 x 400 depois 429, sem criar pedido (corpo inválido).
let co;
for (let i = 0; i < 30; i++) {
  co = await post('/api/loja/checkout', {});
  if (co.status !== 400) break;
}
check('checkout 30 tentativas = 400', co.status === 400, `status=${co.status}`);
const coBloqueado = await post('/api/loja/checkout', {});
check('checkout 31a tentativa = 429', coBloqueado.status === 429, `status=${coBloqueado.status}`);
check('429 checkout traz Retry-After', Number(coBloqueado.retryAfter) > 0);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
