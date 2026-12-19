// Integração Web Push em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@127.0.0.1:PORTA/academia_push_test \
//      JWT_SECRET=<32+ chars> npx tsx tests/push-integracao.ts
// Aplica todas as migrations num banco vazio e exercita subscription +
// envio com sender mockado (nenhum push real sai). NUNCA produção:
// recusa banco cujo nome não termine em _test.
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

const url = process.env.DATABASE_URL ?? '';
if (!/localhost|127\.0\.0\.1/.test(url) || !/_test(\?|$)/.test(url)) {
  console.error('DATABASE_URL precisa ser PostgreSQL local com banco *_test');
  process.exit(2);
}

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

const sql = postgres(url, { max: 1 });
const arquivos = readdirSync('drizzle').filter((f) => f.endsWith('.sql')).sort();
for (const arquivo of arquivos) {
  for (const stmt of readFileSync(`drizzle/${arquivo}`, 'utf8').split('--> statement-breakpoint')) {
    const limpo = stmt.trim();
    if (limpo) await sql.unsafe(limpo);
  }
}
check('migration 0011 aplicada', arquivos.some((f) => f.startsWith('0011')));
const tabelas = await sql`
  select table_name from information_schema.tables
  where table_schema = 'public' and table_name = 'push_subscriptions'`;
check('tabela push_subscriptions criada', tabelas.length === 1);

const [acad] = await sql`insert into academias (nome, slug) values ('Academia Push','acad-push') returning id`;
const [userRow] = await sql`
  insert into users (academia_id, email, nome, role)
  values (${acad.id}, 'aluno@push.com', 'Aluno Push', 'aluno') returning id`;
const [outroRow] = await sql`
  insert into users (academia_id, email, nome, role)
  values (${acad.id}, 'outro@push.com', 'Outro', 'aluno') returning id`;
const user = { id: userRow.id as string, academiaId: acad.id as string };
const outro = { id: outroRow.id as string, academiaId: acad.id as string };

const { salvarSubscription, removerSubscription, contarDispositivos, enviarPushParaUsuario } =
  await import('../src/lib/push-queries');

const sub = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/dispositivo-1',
  p256dh: 'B'.repeat(87),
  auth: 'a'.repeat(22),
};
await salvarSubscription(user, sub, 'Teste UA');
check('1 dispositivo após inscrever', (await contarDispositivos(user)) === 1);
await salvarSubscription(user, { ...sub, auth: 'b'.repeat(22) }, 'Teste UA 2');
check('reinscrever mesmo endpoint não duplica', (await contarDispositivos(user)) === 1);

// Envio com sender mockado: sucesso
let payloadRecebido = '';
const ok = await enviarPushParaUsuario(
  user.academiaId, user.id, 'Nova mensagem', 'Oi!', '/app/comunicacao', 'MENSAGEM',
  async (_s, payload) => { payloadRecebido = payload; },
);
check('envio mockado conta 1', ok.enviados === 1 && ok.falhas === 0);
check('payload JSON com título e link',
  JSON.parse(payloadRecebido).titulo === 'Nova mensagem'
  && JSON.parse(payloadRecebido).link === '/app/comunicacao');

// Sender que devolve 410: subscription apagada
const expirado = await enviarPushParaUsuario(
  user.academiaId, user.id, 'Oi', null, null, 'MENSAGEM',
  async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); },
);
check('410 remove subscription', expirado.removidos === 1);
check('0 dispositivos após expiração', (await contarDispositivos(user)) === 0);

// Sem dispositivos: motivo claro, sem erro
const semDisp = await enviarPushParaUsuario(
  user.academiaId, user.id, 'Oi', null, null, 'MENSAGEM', async () => {},
);
check('sem dispositivos reporta motivo', semDisp.motivo === 'sem_dispositivos');

// Mesmo aparelho troca de login: endpoint migra para o outro usuário
await salvarSubscription(user, sub, null);
await salvarSubscription(outro, sub, null);
check('endpoint migra de usuário',
  (await contarDispositivos(user)) === 0 && (await contarDispositivos(outro)) === 1);

// Remoção só do dono
check('outro não remove alheio', !(await removerSubscription(user, sub.endpoint)));
check('dono remove', await removerSubscription(outro, sub.endpoint));

await sql.end();
console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
