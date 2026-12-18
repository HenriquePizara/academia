// Testes HTTP da coleta de telefone (branch feat/telefone).
// Roda contra um servidor local com banco DESCARTÁVEL (nunca produção).
// Uso: BASE=http://127.0.0.1:3210 node tests/run-telefone-tests.mjs
// O banco de teste precisa das migrations aplicadas + seed.

const BASE = process.env.BASE || 'http://127.0.0.1:3210';
// Senha demo vem do ambiente (fixture descartável do seed de teste);
// nunca literal no repo (achado alto do QA de 18/12/2026).
const DEMO_SENHA = process.env.DEMO_PASSWORD;
const DEMO_ADMIN_SENHA = process.env.DEMO_ADMIN_PASSWORD || DEMO_SENHA;
if (!DEMO_SENHA) {
  console.error('Defina DEMO_PASSWORD (mesma usada no seed do banco de teste).');
  process.exit(2);
}
const SFX = Date.now().toString(36);
const EMAIL_REGISTRO = `registro-tel-${SFX}@academia.wbmonster.com.br`;
const EMAIL_ALUNO_TEL = `aluno-tel-${SFX}@academia.wbmonster.com.br`;
const EMAIL_PERSONAL_TEL = `personal-tel-${SFX}@academia.wbmonster.com.br`;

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
  return { status: r.status, cookie: setCookie.split(';')[0], body: r.json };
}

const admin = await login('admin@academia.wbmonster.com.br', DEMO_ADMIN_SENHA);
check('login admin 200', admin.status === 200, `status=${admin.status}`);
const personal = await login('personal@academia.wbmonster.com.br', DEMO_SENHA);
check('login personal 200', personal.status === 200, `status=${personal.status}`);

// 1. Cadastro com telefone + consentimento -> 201
const reg = await req('/api/auth/register', {
  method: 'POST',
  body: {
    nome: 'Teste Telefone',
    email: EMAIL_REGISTRO,
    senha: 'senha123',
    telefone: '(11) 98765-4321',
    consentimentoTelefone: true,
  },
});
check('cadastro com telefone+consentimento 201', reg.status === 201, `status=${reg.status} ${reg.text.slice(0, 120)}`);

// 2. Cadastro com telefone SEM consentimento -> 400
const regSemConsent = await req('/api/auth/register', {
  method: 'POST',
  body: {
    nome: 'Sem Consentimento',
    email: `sem-consent-${SFX}@academia.wbmonster.com.br`,
    senha: 'senha123',
    telefone: '(11) 98765-4321',
    consentimentoTelefone: false,
  },
});
check('cadastro com telefone sem consentimento 400', regSemConsent.status === 400, `status=${regSemConsent.status}`);

// 3. Cadastro com telefone inválido + consentimento -> 400
const regInvalido = await req('/api/auth/register', {
  method: 'POST',
  body: {
    nome: 'Telefone Ruim',
    email: `tel-ruim-${SFX}@academia.wbmonster.com.br`,
    senha: 'senha123',
    telefone: '123',
    consentimentoTelefone: true,
  },
});
check('cadastro com telefone inválido 400', regInvalido.status === 400, `status=${regInvalido.status}`);

// 4. Cadastro sem telefone continua funcionando -> 201
const regSemTel = await req('/api/auth/register', {
  method: 'POST',
  body: { nome: 'Sem Telefone', email: `sem-tel-${SFX}@academia.wbmonster.com.br`, senha: 'senha123' },
});
check('cadastro sem telefone 201', regSemTel.status === 201, `status=${regSemTel.status}`);

// 5. Admin cria aluno com telefone -> 201 e telefone normalizado na resposta
const criado = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: admin.cookie,
  body: {
    nome: 'Aluno Com Telefone',
    email: EMAIL_ALUNO_TEL,
    senha: 'senha123',
    role: 'aluno',
    telefone: '(21) 99999-8888',
  },
});
check('admin cria aluno com telefone 201', criado.status === 201, `status=${criado.status} ${criado.text.slice(0, 120)}`);
check(
  'telefone guardado normalizado com 55',
  criado.json?.usuario?.telefone === '5521999998888',
  `telefone=${criado.json?.usuario?.telefone}`,
);
const alunoTelId = criado.json?.usuario?.id;

// 6. Admin cria personal com telefone inválido -> 400
const personalRuim = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: admin.cookie,
  body: {
    nome: 'Personal Ruim',
    email: EMAIL_PERSONAL_TEL,
    senha: 'senha123',
    role: 'personal',
    telefone: 'abc',
  },
});
check('admin cria com telefone inválido 400', personalRuim.status === 400, `status=${personalRuim.status}`);

// 7. Admin edita telefone do aluno -> 200, normalizado
const editado = await req('/api/admin/usuarios', {
  method: 'PATCH',
  cookie: admin.cookie,
  body: { id: alunoTelId, telefone: '(11) 91234-5678' },
});
check('admin edita telefone 200', editado.status === 200, `status=${editado.status}`);
check(
  'telefone editado normalizado',
  editado.json?.usuario?.telefone === '5511912345678',
  `telefone=${editado.json?.usuario?.telefone}`,
);

// 8. Admin limpa telefone (null) -> 200
const limpo = await req('/api/admin/usuarios', {
  method: 'PATCH',
  cookie: admin.cookie,
  body: { id: alunoTelId, telefone: null },
});
check('admin limpa telefone 200', limpo.status === 200, `status=${limpo.status}`);
check('telefone limpo é null', limpo.json?.usuario?.telefone === null, `telefone=${limpo.json?.usuario?.telefone}`);

// 9. Aluno não pode criar usuário com telefone -> 403
const alunoLogin = await login(EMAIL_REGISTRO, 'senha123');
check('login aluno registrado 200', alunoLogin.status === 200, `status=${alunoLogin.status}`);
const proibido = await req('/api/admin/usuarios', {
  method: 'POST',
  cookie: alunoLogin.cookie,
  body: { nome: 'X', email: `x-${SFX}@academia.wbmonster.com.br`, senha: 'senha123', role: 'aluno', telefone: '(11) 99999-9999' },
});
check('aluno criar usuário 403', proibido.status === 403, `status=${proibido.status}`);

// 10. Recoloca telefone e verifica o link wa.me nas páginas (HTML)
await req('/api/admin/usuarios', {
  method: 'PATCH',
  cookie: admin.cookie,
  body: { id: alunoTelId, telefone: '(11) 91234-5678' },
});
const paginaAluno = await req(`/app/personal/aluno/${alunoTelId}`, { cookie: personal.cookie });
check('página do aluno 200', paginaAluno.status === 200, `status=${paginaAluno.status}`);
check(
  'página do aluno tem link wa.me com telefone',
  paginaAluno.text.includes('https://wa.me/5511912345678'),
  'link não encontrado',
);
check(
  'página do aluno mostra telefone formatado',
  paginaAluno.text.includes('(11) 91234-5678'),
  'formatado não encontrado',
);
const listaPersonal = await req('/app/personal', { cookie: personal.cookie });
check('painel do personal 200', listaPersonal.status === 200, `status=${listaPersonal.status}`);
check(
  'painel do personal tem link wa.me do aluno',
  listaPersonal.text.includes('https://wa.me/5511912345678'),
  'link não encontrado na lista',
);
const painelAdmin = await req('/app/admin', { cookie: admin.cookie });
check('painel do admin 200', painelAdmin.status === 200, `status=${painelAdmin.status}`);
check(
  'painel do admin tem link wa.me do aluno',
  painelAdmin.text.includes('https://wa.me/5511912345678'),
  'link não encontrado no admin',
);

console.log(`\n${pass} passaram, ${fail} falharam${falhas.length ? `: ${falhas.join(', ')}` : ''}`);
process.exit(fail === 0 ? 0 : 1);
