// Testes HTTP da Fase 2 — Parte B (admin com escrita + webhook MP).
// Roda contra um servidor local com banco DESCARTÁVEL (nunca produção).
// Uso:
//   BASE=http://127.0.0.1:3210 OUTRO_PERSONAL_ID=<uuid> node tests/run-parte-b-tests.mjs
// O banco de teste precisa das migrations aplicadas + seed (ver relatório).

const BASE = process.env.BASE || 'http://127.0.0.1:3210';
// Senha demo vem do ambiente (fixture descartável do seed de teste);
// nunca literal no repo (achado alto do QA de 18/12/2026).
const DEMO_SENHA = process.env.DEMO_PASSWORD;
const DEMO_ADMIN_SENHA = process.env.DEMO_ADMIN_PASSWORD || DEMO_SENHA;
if (!DEMO_SENHA) {
  console.error('Defina DEMO_PASSWORD (mesma usada no seed do banco de teste).');
  process.exit(2);
}
const OUTRO_PERSONAL_ID = process.env.OUTRO_PERSONAL_ID || '';
// E-mails únicos por execução: o teste pode rodar 2x no mesmo banco descartável.
const SFX = Date.now().toString(36);
const EMAIL_PERSONAL_TESTE = `personal-teste-${SFX}@academia.wbmonster.com.br`;
const EMAIL_ALUNO_TESTE = `aluno-teste-${SFX}@academia.wbmonster.com.br`;

let pass = 0;
let fail = 0;
const falhas = [];

function check(nome, cond, detalhe = '') {
  if (cond) {
    pass += 1;
    console.log(`ok - ${nome}`);
  } else {
    fail += 1;
    falhas.push(nome);
    console.log(`FALHOU - ${nome} ${detalhe}`);
  }
}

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
  try {
    json = JSON.parse(text);
  } catch {
    /* html */
  }
  return { status: res.status, text, json, headers: res.headers };
}

async function login(email, senha) {
  const r = await req('/api/auth/login', { method: 'POST', body: { email, senha } });
  const setCookie = r.headers.get('set-cookie') || '';
  const cookie = setCookie.split(';')[0];
  return { status: r.status, cookie, body: r.json };
}

const admin = await login('admin@academia.wbmonster.com.br', DEMO_ADMIN_SENHA);
check('login admin 200', admin.status === 200, `status=${admin.status}`);
const personal = await login('personal@academia.wbmonster.com.br', DEMO_SENHA);
check('login personal 200', personal.status === 200, `status=${personal.status}`);
const aluno = await login('aluno@academia.wbmonster.com.br', DEMO_SENHA);
check('login aluno 200', aluno.status === 200, `status=${aluno.status}`);
check(
  'admin no tenant padrao',
  admin.body?.user?.academiaId === '00000000-0000-0000-0000-000000000001',
  JSON.stringify(admin.body?.user),
);

const home = await req('/');
check('home 200', home.status === 200, `status=${home.status}`);
const semLogin = await req('/app');
check('sem login /app redireciona', semLogin.status === 302, `status=${semLogin.status}`);

// --- Bloqueios de papel ---
const alunoCria = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: aluno.cookie,
  body: { nome: 'X', email: 'x@teste.com', senha: '123456', role: 'aluno' },
});
check('aluno nao cria usuario (403)', alunoCria.status === 403, `status=${alunoCria.status}`);
const personalCria = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: personal.cookie,
  body: { nome: 'X', email: 'x@teste.com', senha: '123456', role: 'aluno' },
});
check(
  'personal nao cria usuario (403)',
  personalCria.status === 403,
  `status=${personalCria.status}`,
);
const alunoVincula = await req('/api/admin/vincular', {
  method: 'POST',
  cookie: aluno.cookie,
  body: { alunoId: '00000000-0000-0000-0000-000000000000', personalId: null },
});
check(
  'aluno nao vincula (403)',
  alunoVincula.status === 403,
  `status=${alunoVincula.status}`,
);

// --- Admin cria usuários ---
const novoPersonal = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: admin.cookie,
  body: {
    nome: 'Personal Teste',
    email: EMAIL_PERSONAL_TESTE,
    senha: '123456',
    role: 'personal',
    cref: '999999-G/SP',
  },
});
check(
  'admin cria personal (201)',
  novoPersonal.status === 201 && Boolean(novoPersonal.json?.usuario?.id),
  `status=${novoPersonal.status} ${novoPersonal.text.slice(0, 200)}`,
);
const personalId = novoPersonal.json?.usuario?.id;
check('resposta nao vaza senhaHash', !JSON.stringify(novoPersonal.json).includes('senhaHash'));

const novoAluno = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: admin.cookie,
  body: {
    nome: 'Aluno Teste',
    email: EMAIL_ALUNO_TESTE,
    senha: '123456',
    role: 'aluno',
  },
});
check(
  'admin cria aluno (201)',
  novoAluno.status === 201 && Boolean(novoAluno.json?.usuario?.id),
  `status=${novoAluno.status} ${novoAluno.text.slice(0, 200)}`,
);
const alunoId = novoAluno.json?.usuario?.id;

const duplicado = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: admin.cookie,
  body: {
    nome: 'Outro',
    email: EMAIL_ALUNO_TESTE,
    senha: '123456',
    role: 'aluno',
  },
});
check('e-mail duplicado no tenant (409)', duplicado.status === 409, `status=${duplicado.status}`);

const criaAdmin = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: admin.cookie,
  body: { nome: 'Admin 2', email: 'admin2@academia.wbmonster.com.br', senha: '123456', role: 'admin' },
});
check('admin nao cria outro admin (400)', criaAdmin.status === 400, `status=${criaAdmin.status}`);

const senhaCurta = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: admin.cookie,
  body: { nome: 'Curta', email: 'curta@academia.wbmonster.com.br', senha: '123', role: 'aluno' },
});
check('senha curta rejeitada (400)', senhaCurta.status === 400, `status=${senhaCurta.status}`);

// --- Vínculo ---
const vinculo = await req('/api/admin/vincular', {
  method: 'POST',
  cookie: admin.cookie,
  body: { alunoId, personalId },
});
check(
  'admin vincula aluno ao personal (200)',
  vinculo.status === 200 && vinculo.json?.aluno?.personalId === personalId,
  `status=${vinculo.status} ${vinculo.text.slice(0, 200)}`,
);

const desvinculo = await req('/api/admin/vincular', {
  method: 'POST',
  cookie: admin.cookie,
  body: { alunoId, personalId: null },
});
check(
  'admin desvincula aluno (200)',
  desvinculo.status === 200 && vinculo.json && desvinculo.json?.aluno?.personalId === null,
  `status=${desvinculo.status} ${desvinculo.text.slice(0, 200)}`,
);

if (OUTRO_PERSONAL_ID) {
  const crossTenant = await req('/api/admin/vincular', {
    method: 'POST',
    cookie: admin.cookie,
    body: { alunoId, personalId: OUTRO_PERSONAL_ID },
  });
  check(
    'vinculo cross-tenant rejeitado (404)',
    crossTenant.status === 404,
    `status=${crossTenant.status} ${crossTenant.text.slice(0, 200)}`,
  );
} else {
  console.log('pulou - vinculo cross-tenant (sem OUTRO_PERSONAL_ID)');
}

// --- Edição ---
const edita = await req('/api/admin/usuarios', {
  method: 'PATCH',
  cookie: admin.cookie,
  body: { id: alunoId, nome: 'Aluno Teste Editado' },
});
check(
  'admin edita nome do aluno (200)',
  edita.status === 200 && edita.json?.usuario?.nome === 'Aluno Teste Editado',
  `status=${edita.status} ${edita.text.slice(0, 200)}`,
);

const trocaSenha = await req('/api/admin/usuarios', {
  method: 'PATCH',
  cookie: admin.cookie,
  body: { id: alunoId, senha: 'nova-senha-123' },
});
check('admin troca senha do aluno (200)', trocaSenha.status === 200, `status=${trocaSenha.status}`);
const loginNovaSenha = await login(EMAIL_ALUNO_TESTE, 'nova-senha-123');
check('login com a nova senha (200)', loginNovaSenha.status === 200, `status=${loginNovaSenha.status}`);

const editaAdmin = await req('/api/admin/usuarios', {
  method: 'PATCH',
  cookie: admin.cookie,
  body: { id: admin.body?.user?.id, nome: 'Admin Hackeado' },
});
check(
  'admin nao edita outro admin (400)',
  editaAdmin.status === 400,
  `status=${editaAdmin.status} ${editaAdmin.text.slice(0, 200)}`,
);

const desativaOutro = await req('/api/admin/usuarios', {
  method: 'PATCH',
  cookie: admin.cookie,
  body: { id: alunoId, ativo: false },
});
check(
  'admin desativa aluno (200)',
  desativaOutro.status === 200 && desativaOutro.json?.usuario?.ativo === false,
  `status=${desativaOutro.status}`,
);
const reativa = await req('/api/admin/usuarios', {
  method: 'PATCH',
  cookie: admin.cookie,
  body: { id: alunoId, ativo: true },
});
check('admin reativa aluno (200)', reativa.status === 200, `status=${reativa.status}`);

// --- Páginas ---
const paginaAdmin = await req('/app/admin', { cookie: admin.cookie });
check(
  'pagina /app/admin 200 com formulario',
  paginaAdmin.status === 200 && paginaAdmin.text.includes('Novo usuário'),
  `status=${paginaAdmin.status}`,
);
const alunoNaAdmin = await req('/app/admin', { cookie: aluno.cookie });
check('aluno barrado em /app/admin (302)', alunoNaAdmin.status === 302, `status=${alunoNaAdmin.status}`);

// --- Webhook sem config ---
const webhook = await req('/api/webhooks/mercadopago', {
  method: 'POST',
  body: { type: 'payment', data: { id: '123' } },
});
check(
  'webhook sem MP configurado (503)',
  webhook.status === 503,
  `status=${webhook.status} ${webhook.text.slice(0, 200)}`,
);

console.log(`\nResultado: ${pass} passaram, ${fail} falharam`);
if (falhas.length > 0) console.log('Falhas:', falhas.join(', '));
process.exit(fail > 0 ? 1 : 0);
