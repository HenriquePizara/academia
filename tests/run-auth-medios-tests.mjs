// QA médios 18/12/2026 — login por tenant, revalidação JWT no banco e
// headers de segurança. Contra servidor + banco DESCARTÁVEIS locais.
// Uso: BASE=http://127.0.0.1:3210 DATABASE_URL=postgres://...localhost... \
//      DEMO_PASSWORD=... DEMO_ADMIN_PASSWORD=... node tests/run-auth-medios-tests.mjs
// Nunca rodar contra produção (recusa BASE/DATABASE_URL não locais).
import postgres from 'postgres';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';

const BASE = process.env.BASE || 'http://127.0.0.1:3210';
const DB_URL = process.env.DATABASE_URL || '';
if (!/127\.0\.0\.1|localhost/.test(BASE) || !/127\.0\.0\.1|localhost/.test(DB_URL)) {
  console.error('Recusando: só roda contra localhost descartável.');
  process.exit(2);
}
const DEMO_SENHA = process.env.DEMO_PASSWORD;
const DEMO_ADMIN_SENHA = process.env.DEMO_ADMIN_PASSWORD || DEMO_SENHA;
if (!DEMO_SENHA) { console.error('Defina DEMO_PASSWORD.'); process.exit(2); }

let pass = 0, fail = 0;
function check(nome, cond, extra = '') {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome} ${extra}`); }
}

const sql = postgres(DB_URL, { max: 1 });
const SFX = Date.now().toString(36);

async function req(path, { method = 'GET', cookie, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  const setCookie = res.headers.get('set-cookie') || '';
  const m = setCookie.match(/academia_token=([^;]+)/);
  return { status: res.status, json, headers: res.headers, cookie: m ? `academia_token=${m[1]}` : null };
}
const login = (email, senha, academiaSlug) =>
  req('/api/auth/login', { method: 'POST', body: { email, senha, ...(academiaSlug ? { academiaSlug } : {}) } });

// --- headers de segurança em públicas e protegidas ---
for (const path of ['/', '/login', '/loja/academia']) {
  const r = await req(path);
  check(`headers ${path} 200`, r.status === 200, `status=${r.status}`);
  check(`CSP ${path}`, (r.headers.get('content-security-policy') || '').includes("default-src 'self'"));
  check(`nosniff ${path}`, r.headers.get('x-content-type-options') === 'nosniff');
  check(`frame DENY ${path}`, r.headers.get('x-frame-options') === 'DENY');
  check(`referrer ${path}`, (r.headers.get('referrer-policy') || '').length > 0);
  check(`permissions ${path}`, (r.headers.get('permissions-policy') || '').includes('camera=()'));
}
{
  const r = await req('/api/auth/me');
  check('API sem login 401 com headers', r.status === 401 && !!r.headers.get('content-security-policy'));
  const r2 = await req('/app');
  check('página protegida sem login 302 com headers', r2.status === 302 && !!r2.headers.get('x-frame-options'));
}

// --- tenant único segue igual ---
const emailUnico = `unico-${SFX}@exemplo.invalid`;
{
  const reg = await req('/api/auth/register', {
    method: 'POST',
    body: { nome: 'Usuário Único', email: emailUnico, senha: 'senha-unico-123', role: 'aluno' },
  });
  check('registro tenant único 200/201', [200, 201].includes(reg.status), `status=${reg.status}`);
  const ok = await login(emailUnico, 'senha-unico-123');
  check('login tenant único sem slug 200', ok.status === 200, `status=${ok.status}`);
  const me = await req('/api/auth/me', { cookie: ok.cookie });
  check('me autenticado 200 com headers', me.status === 200 && !!me.headers.get('content-security-policy'));
}

// --- mesmo e-mail, senhas diferentes em 2 academias ---
const [acadPadrao] = await sql`select id, slug from academias where slug = 'academia'`;
const outraId = randomUUID();
const outraSlug = `outra-${SFX}`;
await sql`insert into academias (id, nome, slug) values (${outraId}, 'Outra Academia', ${outraSlug})`;

const emailDiff = `diff-${SFX}@exemplo.invalid`;
await req('/api/auth/register', {
  method: 'POST',
  body: { nome: 'Diff Um', email: emailDiff, senha: 'senha-um-12345', role: 'aluno' },
});
await sql`insert into users (academia_id, email, nome, role, provider, senha_hash, ativo)
  values (${outraId}, ${emailDiff}, 'Diff Dois', 'personal', 'email', ${await bcrypt.hash('senha-dois-12345', 12)}, true)`;
{
  const um = await login(emailDiff, 'senha-um-12345');
  check('mesmo e-mail senha 1 entra na academia padrão',
    um.status === 200 && um.json?.user?.academiaId === acadPadrao.id, `status=${um.status}`);
  const dois = await login(emailDiff, 'senha-dois-12345');
  check('mesmo e-mail senha 2 entra na outra academia',
    dois.status === 200 && dois.json?.user?.academiaId === outraId, `status=${dois.status}`);
}

// --- mesmo e-mail E mesma senha: exige slug ---
const emailIgual = `igual-${SFX}@exemplo.invalid`;
await req('/api/auth/register', {
  method: 'POST',
  body: { nome: 'Igual Um', email: emailIgual, senha: 'senha-igual-123', role: 'aluno' },
});
await sql`insert into users (academia_id, email, nome, role, provider, senha_hash, ativo)
  values (${outraId}, ${emailIgual}, 'Igual Dois', 'aluno', 'email', ${await bcrypt.hash('senha-igual-123', 12)}, true)`;
{
  const semSlug = await login(emailIgual, 'senha-igual-123');
  check('mesma senha sem slug bloqueia pedindo academia',
    semSlug.status === 409 && semSlug.json?.code === 'ACADEMIA_NECESSARIA', `status=${semSlug.status}`);
  const comOutra = await login(emailIgual, 'senha-igual-123', outraSlug);
  check('com slug outra entra na outra',
    comOutra.status === 200 && comOutra.json?.user?.academiaId === outraId, `status=${comOutra.status}`);
  const comPadrao = await login(emailIgual, 'senha-igual-123', 'academia');
  check('com slug academia entra na padrão',
    comPadrao.status === 200 && comPadrao.json?.user?.academiaId === acadPadrao.id, `status=${comPadrao.status}`);
  const slugErrado = await login(emailIgual, 'senha-igual-123', 'nao-existe');
  check('slug errado falha genérico 401', slugErrado.status === 401, `status=${slugErrado.status}`);
  const senhaErrada = await login(emailIgual, 'errada', outraSlug);
  check('senha errada com slug 401 genérico', senhaErrada.status === 401);
}

// --- revalidação: role rebaixado no banco perde acesso com token antigo ---
{
  const admin = await login('admin@academia.wbmonster.com.br', DEMO_ADMIN_SENHA);
  check('login admin demo 200', admin.status === 200, `status=${admin.status}`);
  const antes = await req('/app/admin', { cookie: admin.cookie });
  check('admin acessa /app/admin 200', antes.status === 200, `status=${antes.status}`);
  await sql`update users set role = 'aluno' where email = 'admin@academia.wbmonster.com.br'`;
  const depois = await req('/app/admin', { cookie: admin.cookie });
  check('role rebaixado no banco: token antigo perde admin (302)', depois.status === 302, `status=${depois.status}`);
  const depoisApi = await req('/api/admin/usuarios', { method: 'POST', cookie: admin.cookie, body: {} });
  check('role rebaixado: API admin 403', depoisApi.status === 403, `status=${depoisApi.status}`);
  const me = await req('/api/auth/me', { cookie: admin.cookie });
  check('me reflete role do banco', me.status === 200 && me.json?.user?.role === 'aluno',
    `status=${me.status} role=${me.json?.user?.role}`);
  await sql`update users set role = 'admin' where email = 'admin@academia.wbmonster.com.br'`;
  const restaurado = await req('/app/admin', { cookie: admin.cookie });
  check('role restaurado volta a acessar', restaurado.status === 200, `status=${restaurado.status}`);
}

// --- revalidação: desativado e excluído derrubam o token ---
{
  const personal = await login('personal@academia.wbmonster.com.br', DEMO_SENHA);
  check('login personal demo 200', personal.status === 200, `status=${personal.status}`);
  await sql`update users set ativo = false where email = 'personal@academia.wbmonster.com.br'`;
  const meOff = await req('/api/auth/me', { cookie: personal.cookie });
  check('usuário desativado: token antigo 401', meOff.status === 401, `status=${meOff.status}`);
  const loginOff = await login('personal@academia.wbmonster.com.br', DEMO_SENHA);
  check('usuário desativado não loga', loginOff.status === 401, `status=${loginOff.status}`);
  await sql`update users set ativo = true where email = 'personal@academia.wbmonster.com.br'`;
  const meOn = await req('/api/auth/me', { cookie: personal.cookie });
  check('reativado volta a valer', meOn.status === 200, `status=${meOn.status}`);

  const emailTemp = `temp-${SFX}@exemplo.invalid`;
  await req('/api/auth/register', {
    method: 'POST',
    body: { nome: 'Temp', email: emailTemp, senha: 'senha-temp-123', role: 'aluno' },
  });
  const temp = await login(emailTemp, 'senha-temp-123');
  check('login temp 200', temp.status === 200, `status=${temp.status}`);
  await sql`delete from users where email = ${emailTemp}`;
  const meDel = await req('/api/auth/me', { cookie: temp.cookie });
  check('usuário excluído: token antigo 401', meDel.status === 401, `status=${meDel.status}`);
}

await sql.end();
console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
