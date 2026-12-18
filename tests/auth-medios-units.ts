// Uso: DATABASE_URL=postgres://descartavel JWT_SECRET=fixture... npx tsx tests/auth-medios-units.ts
// QA médios 18/12/2026: JWT sem fallback de segredo.
import { resolverSegredoJwt } from '../src/lib/auth';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}
function lanca(nome: string, env: Record<string, string | undefined>) {
  try {
    resolverSegredoJwt(env);
    check(nome, false);
  } catch (e: any) {
    check(nome, String(e?.message ?? '').includes('JWT_SECRET'));
  }
}

lanca('sem JWT_SECRET falha fechado', {});
lanca('JWT_SECRET vazio falha fechado', { JWT_SECRET: '' });
lanca('JWT_SECRET curto falha fechado', { JWT_SECRET: 'curto-demais' });
lanca('JWT_SECRET 31 chars falha fechado', { JWT_SECRET: 'x'.repeat(31) });
check(
  'JWT_SECRET 32+ chars aceito',
  resolverSegredoJwt({ JWT_SECRET: 'x'.repeat(32) }) === 'x'.repeat(32),
);
check(
  'segredo longo devolvido intacto',
  resolverSegredoJwt({ JWT_SECRET: 'fixture-com-mais-de-32-caracteres-123456' }).length > 32,
);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
