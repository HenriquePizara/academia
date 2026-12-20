// Integração Fase C (adesão) em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@127.0.0.1:PORTA/banco npx tsx tests/adesao-integracao.ts
// Aplica todas as migrations num banco vazio e exercita diário estendido,
// metas/checks/streak, orientações, painel de churn, lembrete anti-spam
// e isolamento tenant/papéis. NUNCA apontar para produção.
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

const url = process.env.DATABASE_URL ?? '';
if (!/localhost|127\.0\.0\.1/.test(url)) {
  console.error('DATABASE_URL precisa ser de um PostgreSQL local descartável');
  process.exit(2);
}

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

const sql = postgres(url, { max: 1 });
const arquivos = readdirSync('drizzle').filter((f) => f.endsWith('.sql')).sort();
console.log('migrations:', arquivos.join(', '));
for (const arquivo of arquivos) {
  for (const stmt of readFileSync(`drizzle/${arquivo}`, 'utf8').split('--> statement-breakpoint')) {
    const limpo = stmt.trim();
    if (limpo) await sql.unsafe(limpo);
  }
}
check('migration 0013 aplicada', arquivos.some((f) => f.startsWith('0013')));
const tabelas = await sql`
  select table_name from information_schema.tables where table_schema = 'public'
  and table_name in ('metas','meta_checks','diario_registros')`;
check('metas + meta_checks + diario existem', tabelas.length === 3);
const colunas = await sql`
  select column_name from information_schema.columns
  where table_name = 'diario_registros'
    and column_name in ('refeicao_feita','treino_feito','peso_kg','foto_url','registrado_em')`;
check('diario ganhou 5 colunas da Fase C', colunas.length === 5);
const [totalTabelas] = await sql`
  select count(*)::int c from information_schema.tables where table_schema = 'public'`;
check('76 tabelas no total', totalTabelas.c === 76);

const hojeISO = new Date().toISOString().slice(0, 10);
const dia = (offset: number) => {
  const d = new Date(`${hojeISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const [acadA] = await sql`insert into academias (nome, slug) values ('Academia A','acad-a') returning id`;
const [acadB] = await sql`insert into academias (nome, slug) values ('Academia B','acad-b') returning id`;
async function usuario(academiaId: string, email: string, nome: string, role: string) {
  const [row] = await sql`
    insert into users (academia_id, email, nome, role)
    values (${academiaId}, ${email}, ${nome}, ${role}) returning id`;
  return row.id as string;
}
const personalA = await usuario(acadA.id, 'personal@a.com', 'Personal A', 'personal');
const personalA2 = await usuario(acadA.id, 'personal2@a.com', 'Personal A2', 'personal');
const alunoA = await usuario(acadA.id, 'aluno@a.com', 'Maria Silva', 'aluno');
const alunoSumido = await usuario(acadA.id, 'sumido@a.com', 'Joao Sumido', 'aluno');
const personalB = await usuario(acadB.id, 'personal@b.com', 'Personal B', 'personal');
const alunoB = await usuario(acadB.id, 'aluno@b.com', 'Aluno B', 'aluno');

async function cliente(academiaId: string, userId: string, personalId: string, nome: string) {
  const [row] = await sql`
    insert into clientes (academia_id, user_id, personal_id, nome, etapa)
    values (${academiaId}, ${userId}, ${personalId}, ${nome}, 'EM_ACOMPANHAMENTO')
    returning id`;
  return row.id as string;
}
const clienteId = await cliente(acadA.id, alunoA, personalA, 'Maria Silva');
const clienteSumidoId = await cliente(acadA.id, alunoSumido, personalA, 'Joao Sumido');
const clienteBId = await cliente(acadB.id, alunoB, personalB, 'Aluno B');
// Diário antigo do sumido (10 dias atrás) direto no banco.
await sql`
  insert into diario_registros (academia_id, cliente_id, autor_id, data, texto)
  values (${acadA.id}, ${clienteSumidoId}, ${alunoSumido}, ${dia(-10)}, 'ultimo registro')`;
await sql.end();

const aq = await import('../src/lib/adesao-queries');
const pq = await import('../src/lib/prescricao-queries');
const userPersonal = { id: personalA, role: 'personal' as const, academiaId: acadA.id };
const userPersonal2 = { id: personalA2, role: 'personal' as const, academiaId: acadA.id };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id };
const userB = { id: personalB, role: 'personal' as const, academiaId: acadB.id };
const userAlunoB = { id: alunoB, role: 'aluno' as const, academiaId: acadB.id };

// Diário estendido pelo aluno
const diario = await aq.registrarDiario(userAluno, clienteId, {
  refeicaoFeita: true, treinoFeito: true, pesoKg: '80,5',
  fotoUrl: 'https://exemplo.com/foto.jpg', aguaMl: 2000, texto: 'Dia bom',
});
check('diario com refeicao/treino/peso/foto', Boolean(diario
  && (diario as any).refeicaoFeita === true && (diario as any).treinoFeito === true
  && Number((diario as any).pesoKg) === 80.5
  && (diario as any).fotoUrl === 'https://exemplo.com/foto.jpg'
  && (diario as any).registradoEm));
const diario2 = await aq.registrarDiario(userAluno, clienteId, { humor: 4 });
check('reenvio do dia atualiza sem apagar', Boolean(diario2
  && (diario2 as any).id === (diario as any).id
  && (diario2 as any).refeicaoFeita === true && (diario2 as any).humor === 4));
let lancou = false;
try { await aq.registrarDiario(userAluno, clienteId, { fotoUrl: 'javascript:alert(1)' }); }
catch { lancou = true; }
check('foto com URL invalida recusa', lancou);

// Aviso ao personal: 1x/dia (diário novo avisou; reenvio não)
const sql2 = postgres(url, { max: 1 });
const avisos = await sql2`
  select titulo from notificacoes
  where user_id = ${personalA} and tipo = 'ADESAO' and titulo like 'Aluno registrou%'`;
check('personal avisado 1x do registro', avisos.length === 1);

// Metas: treinador cria, aluno cria, check + streak
const metaAgua = await aq.criarMeta(userPersonal, clienteId,
  { titulo: 'Beber 2L de água', tipo: 'AGUA', alvo: 2000 });
check('meta do treinador com alvo/unidade', Boolean(metaAgua
  && Number(metaAgua.alvo) === 2000 && metaAgua.unidade === 'ml'));
const metaPassos = await aq.criarMeta(userAluno, clienteId,
  { titulo: '8000 passos', tipo: 'PASSOS', alvo: 8000 });
check('meta do aluno', Boolean(metaPassos && metaPassos.autorId === alunoA));
const avisosAluno = await sql2`
  select titulo from notificacoes where user_id = ${alunoA} and tipo = 'ADESAO'`;
check('aluno avisado da meta do treinador', avisosAluno.some((a: any) => a.titulo.includes('Nova meta')));

await aq.registrarCheck(userAluno, clienteId, metaAgua!.id, { data: dia(-2), valor: 2100 });
await aq.registrarCheck(userAluno, clienteId, metaAgua!.id, { data: dia(-1), valor: 2000 });
const checkHoje = await aq.registrarCheck(userAluno, clienteId, metaAgua!.id, { valor: 1500 });
check('check de hoje gravado', Boolean(checkHoje && checkHoje.feito && checkHoje.data === hojeISO));
const checkReenvio = await aq.registrarCheck(userAluno, clienteId, metaAgua!.id, { valor: 2200 });
check('check reenvio atualiza mesmo dia', Boolean(checkReenvio
  && checkReenvio.id === checkHoje!.id && Number(checkReenvio.valor) === 2200));
lancou = false;
try { await aq.registrarCheck(userAluno, clienteId, metaAgua!.id, { data: dia(1) }); }
catch { lancou = true; }
check('check futuro recusa', lancou);

const adesao = await aq.getAdesaoAluno(userAluno);
const metaAguaVista = adesao?.metas.find((m) => m.id === metaAgua!.id);
check('streak 3 dias', metaAguaVista?.streak === 3);
check('feito hoje + alvo batido', Boolean(metaAguaVista?.feitoHoje && metaAguaVista?.bateuAlvoHoje));
check('adesao status em dia + resumo', adesao?.status === 'em_dia'
  && adesao?.resumo7d.treinos7d === 1 && adesao?.resumo7d.ultimoPesoKg === 80.5);

// Check não gera segundo aviso no mesmo dia (diário já avisou)
const avisos2 = await sql2`
  select count(*)::int c from notificacoes
  where user_id = ${personalA} and tipo = 'ADESAO' and titulo like 'Aluno registrou%'`;
check('anti-spam: check nao avisa de novo hoje', avisos2[0].c === 1);

// Inativar meta barra check
await aq.definirMetaAtiva(userAluno, clienteId, metaPassos!.id, false);
lancou = false;
try { await aq.registrarCheck(userAluno, clienteId, metaPassos!.id, {}); }
catch { lancou = true; }
check('meta inativa nao recebe check', lancou);

// Orientação visível x nota interna
const orientacao = await aq.criarOrientacao(userPersonal, clienteId,
  { titulo: 'Proteína', texto: 'Caprichar na proteína do café' });
check('orientacao criada visivel', Boolean(orientacao && (orientacao as any).visivelAluno === true));
await pq.criarRegistro(userPersonal, clienteId, 'nota', { texto: 'Nota interna secreta' });
const prescricaoAluno = await pq.getPrescricao(userAluno, clienteId);
check('aluno ve orientacao, nao nota interna', Boolean(prescricaoAluno
  && prescricaoAluno.orientacoes.length === 1
  && prescricaoAluno.notas.every((n) => n.visivelAluno)
  && !JSON.stringify(prescricaoAluno).includes('secreta')));
const prescricaoPersonal = await pq.getPrescricao(userPersonal, clienteId);
check('treinador ve nota interna + orientacao', Boolean(prescricaoPersonal
  && prescricaoPersonal.notas.length === 2 && prescricaoPersonal.orientacoes.length === 1));
lancou = false;
try { await aq.criarOrientacao(userAluno, clienteId, { texto: 'oi' }); }
catch { lancou = true; }
check('aluno nao cria orientacao', lancou);

// Painel do professor: churn
const painel = await aq.painelAdesao(userPersonal);
const maria = painel?.alunos.find((a) => a.id === clienteId);
const joao = painel?.alunos.find((a) => a.id === clienteSumidoId);
check('painel maria em dia registrou hoje', Boolean(maria?.status === 'em_dia' && maria?.registrouHoje));
check('painel joao sumiu ha 10 dias', Boolean(joao?.status === 'sumiu' && joao?.diasSemRegistrar === 10));
check('painel ordena risco primeiro', painel?.alunos[0]?.id === clienteSumidoId);
check('painel totais', painel?.totais.sumiram === 1 && painel?.totais.registraramHoje === 1);

// Lembrete de retorno anti-spam
const lembrete1 = await aq.enviarLembreteRetorno(userPersonal, clienteSumidoId);
const lembrete2 = await aq.enviarLembreteRetorno(userPersonal, clienteSumidoId);
check('lembrete enviado 1x', lembrete1?.enviado === true);
check('lembrete repetido barrado', lembrete2?.enviado === false);
const lembretes = await sql2`
  select count(*)::int c from notificacoes
  where user_id = ${alunoSumido} and titulo like 'Sentimos sua falta%'`;
check('so 1 lembrete gravado', lembretes[0].c === 1);
await sql2.end();

// Isolamento tenant/papéis
check('outro tenant nao ve adesao', (await aq.getAdesao(userB, clienteId)) === null);
check('outro tenant nao cria meta', (await aq.criarMeta(userB, clienteId, { titulo: 'X' })) === null);
check('aluno nao ve adesao de outro', (await aq.getAdesao(userAlunoB, clienteId)) === null);
check('aluno nao acessa painel', (await aq.painelAdesao(userAluno)) === null);
const painelB = await aq.painelAdesao(userB);
check('painel isolado por tenant', Boolean(painelB
  && painelB.alunos.length === 1 && painelB.alunos[0].id === clienteBId));
// Personal do mesmo tenant sem vínculo: regra do CRM (cliente tem personal
// definido) barra a ficha/adesão dele.
check('personal sem vinculo nao ve cliente do outro',
  (await aq.getAdesao(userPersonal2, clienteId)) === null);
let checkOutroLancou = false;
try {
  const r = await aq.registrarCheck(userAlunoB, clienteId, metaAgua!.id, {});
  checkOutroLancou = r === null;
} catch { checkOutroLancou = true; }
check('aluno de outro tenant nao marca check', checkOutroLancou);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
