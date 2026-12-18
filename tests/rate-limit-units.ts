// Uso: npx tsx tests/rate-limit-units.ts
// Achado alto do QA de 18/12/2026: rate limit login/registro/checkout.
import {
  RATE_LIMITS, SlidingWindowRateLimiter, chaveCheckout, chaveLoginConta,
  chaveLoginIp, chaveRegistro, normalizarIp, respostaRateLimit,
} from '../src/lib/rate-limit';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

const t0 = 1_700_000_000_000;

// Janela deslizante: libera ate o limite, bloqueia depois.
{
  const rl = new SlidingWindowRateLimiter();
  const r = [0, 1, 2].map((i) => rl.consume('k', 3, 60_000, t0 + i * 1000));
  check('dentro do limite libera', r.every((x) => x.allowed));
  check('remaining decresce', r[0].remaining === 2 && r[2].remaining === 0);
  const bloqueado = rl.consume('k', 3, 60_000, t0 + 3000);
  check('acima do limite bloqueia', !bloqueado.allowed);
  check('retry-after ate a mais antiga sair', bloqueado.retryAfterSeconds === 57);
  // Insistir nao estende o bloqueio (tentativa bloqueada nao registra).
  const insistiu = rl.consume('k', 3, 60_000, t0 + 30_000);
  check('insistir nao estende bloqueio', !insistiu.allowed && insistiu.retryAfterSeconds === 30);
  // Expiracao: janela desliza e libera de novo.
  check('apos expirar a mais antiga libera', rl.consume('k', 3, 60_000, t0 + 60_001).allowed);
  check('janela toda expirada zera', rl.consume('k', 3, 60_000, t0 + 200_000).allowed);
}

// Chaves independentes.
{
  const rl = new SlidingWindowRateLimiter();
  rl.consume('a', 1, 60_000, t0);
  check('chave estourada bloqueia', !rl.consume('a', 1, 60_000, t0 + 1).allowed);
  check('outra chave nao e afetada', rl.consume('b', 1, 60_000, t0 + 1).allowed);
}

// consumeAll tudo ou nada (login conta + IP).
{
  const rl = new SlidingWindowRateLimiter();
  const regras = [
    { key: 'conta', limit: 2, windowMs: 60_000 },
    { key: 'ip', limit: 10, windowMs: 60_000 },
  ];
  check('consumeAll libera', rl.consumeAll(regras, t0).allowed);
  check('consumeAll libera 2', rl.consumeAll(regras, t0 + 1).allowed);
  check('consumeAll bloqueia pela conta', !rl.consumeAll(regras, t0 + 2).allowed);
  // Bloqueio nao registrou no IP: ainda cabem 8 tentativas de outra conta.
  let liberadas = 0;
  for (let i = 0; i < 10; i++) {
    if (rl.consumeAll([{ key: 'outra', limit: 99, windowMs: 60_000 }, regras[1]], t0 + 3 + i).allowed) liberadas++;
  }
  check('bloqueio nao consumiu cota do IP', liberadas === 8);
}

// Sucesso limpa a conta (clear), sem limpar o IP.
{
  const rl = new SlidingWindowRateLimiter();
  const conta = chaveLoginConta('1.2.3.4', ' Admin@Exemplo.com ');
  const ip = chaveLoginIp('1.2.3.4');
  for (let i = 0; i < RATE_LIMITS.loginConta.limit; i++) {
    rl.consumeAll([
      { key: conta, ...RATE_LIMITS.loginConta },
      { key: ip, ...RATE_LIMITS.loginIp },
    ], t0 + i);
  }
  check('conta no limite bloqueia', !rl.consume(conta, RATE_LIMITS.loginConta.limit, RATE_LIMITS.loginConta.windowMs, t0 + 99).allowed);
  rl.clear(conta);
  check('clear apos sucesso libera a conta', rl.consume(conta, RATE_LIMITS.loginConta.limit, RATE_LIMITS.loginConta.windowMs, t0 + 100).allowed);
}

// Chaves e normalizacao.
check('chave login normaliza e-mail', chaveLoginConta('1.1.1.1', ' A@B.COM ') === 'login:conta:1.1.1.1:a@b.com');
check('chaves distintas por rota', chaveRegistro('1.1.1.1') !== chaveCheckout('1.1.1.1'));
check('ip vazio vira desconhecido', normalizarIp(undefined) === 'desconhecido' && normalizarIp('') === 'desconhecido');
check('ip ipv4-mapped normaliza', normalizarIp('::ffff:192.168.0.1') === '192.168.0.1');
check('limites combinados no QA', RATE_LIMITS.loginConta.limit === 20
  && RATE_LIMITS.registro.limit === 10 && RATE_LIMITS.checkout.limit === 30);

// Teto de chaves (memoria): despeja antigas, nao cresce sem limite.
{
  const rl = new SlidingWindowRateLimiter(5);
  for (let i = 0; i < 20; i++) rl.consume(`k${i}`, 5, 60_000, t0 + i);
  check('teto de chaves respeitado', rl.size <= 5);
}

// Resposta 429.
{
  const res = respostaRateLimit(42);
  check('429 com Retry-After', res.status === 429 && res.headers.get('Retry-After') === '42');
  const body = await res.json();
  check('mensagem generica pt-BR', typeof body.error === 'string' && body.error.includes('Muitas tentativas'));
}

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
