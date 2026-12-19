// Integração Fase D (captação e retenção) em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@localhost:PORTA/banco npx tsx tests/captacao-integracao.ts
// Aplica todas as migrations num banco vazio e exercita pré-avaliação,
// lead/agendamento, conversão em cliente, régua, modelos, push
// anti-spam, estatísticas e isolamento tenant/papéis. NUNCA produção.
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
check('migration 0014 aplicada', arquivos.some((f) => f.startsWith('0014')));
const [totalTabelas] = await sql`
  select count(*)::int c from information_schema.tables where table_schema = 'public'`;
check('68 tabelas no total', totalTabelas.c === 68);

const hojeISO = new Date().toISOString().slice(0, 10);
const dia = (offset: number) => {
  const d = new Date(`${hojeISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const nascimentoHoje = `${Number(hojeISO.slice(0, 4)) - 30}${hojeISO.slice(4)}`;

const [acadA] = await sql`insert into academias (nome, slug) values ('Academia A','acad-a') returning id`;
const [acadB] = await sql`insert into academias (nome, slug) values ('Academia B','acad-b') returning id`;
async function usuario(academiaId: string, email: string, nome: string, role: string) {
  const [row] = await sql`
    insert into users (academia_id, email, nome, role)
    values (${academiaId}, ${email}, ${nome}, ${role}) returning id`;
  return row.id as string;
}
const personalA = await usuario(acadA.id, 'personal@a.com', 'Personal A', 'personal');
const alunoA = await usuario(acadA.id, 'aluno@a.com', 'Maria Silva', 'aluno');
const personalB = await usuario(acadB.id, 'personal@b.com', 'Personal B', 'personal');

// Produto ativo p/ página pública + cliente aniversariante/inadimplente/sumido
const [produto] = await sql`
  insert into produtos (academia_id, nome, descricao, tipo, status, duracao_dias)
  values (${acadA.id}, 'Mensal', 'Acesso total', 'PLANO', 'ATIVO', 30) returning id`;
await sql`
  insert into precos (academia_id, produto_id, valor_centavos, recorrente)
  values (${acadA.id}, ${produto.id}, 14990, true)`;
const [clienteMaria] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, telefone, data_nascimento, etapa)
  values (${acadA.id}, ${alunoA}, ${personalA}, 'Maria Silva', 'maria@a.com', '5511999998888',
          ${nascimentoHoje}, 'EM_ACOMPANHAMENTO') returning id`;
await sql`
  insert into diario_registros (academia_id, cliente_id, autor_id, data, texto, treino_feito)
  values (${acadA.id}, ${clienteMaria.id}, ${alunoA}, ${dia(-10)}, 'ultimo', true)`;
await sql`
  insert into transacoes_financeiras
    (academia_id, cliente_id, autor_id, tipo, categoria, descricao, valor_centavos, origem, status, vencimento)
  values (${acadA.id}, ${clienteMaria.id}, ${personalA}, 'RECEITA', 'Mensalidade',
          'Mensalidade Maria', 14990, 'MENSALIDADE', 'PENDENTE', ${dia(-5)})`;
await sql.end();

const cq = await import('../src/lib/captacao-queries');
const userA = { id: personalA, role: 'personal' as const, academiaId: acadA.id, nome: 'Personal A' };
const userB = { id: personalB, role: 'personal' as const, academiaId: acadB.id, nome: 'Personal B' };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id };

// Página pública: só apresentação + planos, sem dado de aluno
const pagina = await cq.getPaginaPublica('acad-a');
check('pagina publica resolve slug', Boolean(pagina && pagina.academia.nome === 'Academia A'));
check('pagina publica lista plano ativo', Boolean(pagina
  && pagina.produtos.length === 1 && pagina.produtos[0].precoCentavos === 14990));
check('pagina publica nao vaza aluno',
  !JSON.stringify(pagina).includes('Maria') && !JSON.stringify(pagina).includes('maria@a.com'));
check('pagina publica slug inexistente null', await cq.getPaginaPublica('nao-existe') === null);
check('pagina publica slug invalido null', await cq.getPaginaPublica('../acad-a') === null);

// Pré-avaliação pública + alerta PAR-Q + aviso ao treinador
const pre = await cq.registrarPreAvaliacao('acad-a', {
  nome: 'Ana Souza', telefone: '(11) 98888-7777', email: 'ana@exemplo.com',
  objetivo: 'Emagrecer', historicoTreino: 'Nunca treinei',
  parq: [false, true, false, false, false, false, false],
});
check('pre-avaliacao gravada com alerta', Boolean(pre && pre.parqAlerta && pre.status === 'NOVO'));
check('pre-avaliacao slug errado null',
  await cq.registrarPreAvaliacao('acad-x', {
    nome: 'X', email: 'x@exemplo.com', objetivo: 'Outro', parq: Array(7).fill(false),
  }) === null);
let lancou = false;
try {
  await cq.registrarPreAvaliacao('acad-a', {
    nome: 'Sem Parq', email: 's@exemplo.com', objetivo: 'Outro', parq: [true],
  });
} catch { lancou = true; }
check('pre-avaliacao invalida recusa', lancou);

// Lead experimental com data -> agendamento interno; sem data -> só lead
const lead = await cq.registrarLeadExperimental('acad-a', {
  nome: 'Carlos Lima', telefone: '11977776666',
  dataPreferida: dia(2), horarioPreferido: '18:30',
});
check('lead com agendamento interno', Boolean(lead && lead.agendaEventoId && lead.status === 'NOVO'));
const leadSemData = await cq.registrarLeadExperimental('acad-a', {
  nome: 'Duda', email: 'duda@exemplo.com', horarioPreferido: 'Manhã (6h–10h)',
});
check('lead sem data sem agendamento', Boolean(leadSemData && !leadSemData.agendaEventoId));

// Painel: isolamento tenant/papel
const painelA = await cq.painelCaptacao(userA);
check('painel lista pre e leads do tenant',
  painelA.preAvaliacoes.length === 1 && painelA.leads.length === 2
  && painelA.totais.preComAlerta === 1 && painelA.links?.paginaPublica === '/a/acad-a');
const painelB = await cq.painelCaptacao(userB);
check('painel de outro tenant vazio',
  painelB.preAvaliacoes.length === 0 && painelB.leads.length === 0);
lancou = false;
try { await cq.painelCaptacao(userAluno); } catch { lancou = true; }
check('aluno nao ve painel de captacao', lancou);

// Conversão em cliente (cria pré-cadastro + entregas; idempotente)
const conv = await cq.converterPreAvaliacao(userA, pre!.id);
check('conversao cria cliente', Boolean(conv && conv.clienteId && !conv.reaproveitado));
const conv2 = await cq.converterPreAvaliacao(userA, pre!.id);
check('conversao idempotente', Boolean(conv2 && conv2.clienteId === conv!.clienteId));
check('conversao de outro tenant null', await cq.converterLead(userB, lead!.id) === null);
const convLead = await cq.converterLead(userA, lead!.id);
check('lead convertido em cliente', Boolean(convLead && convLead.clienteId));
const sql2 = postgres(url, { max: 1 });
const entregas = await sql2`
  select count(*)::int c from cliente_entregas where cliente_id = ${conv!.clienteId}`;
check('cliente convertido ganha checklist', entregas[0].c === 5);
const participantes = await sql2`
  select count(*)::int c from agenda_participantes
  where cliente_id = ${convLead!.clienteId} and evento_id = ${lead!.agendaEventoId}`;
check('lead convertido entra no agendamento', participantes[0].c === 1);
const avisos = await sql2`
  select count(*)::int c from notificacoes where user_id = ${personalA} and tipo = 'CAPTACAO'`;
check('treinador avisado da captacao', avisos[0].c >= 3);

// Régua: aniversariante hoje, sumida, inadimplente, wa.me manual
const regua = await cq.painelRetencao(userA);
check('regua aniversariante hoje', regua.aniversariantes.some(
  (a) => a.nome === 'Maria Silva' && a.diasParaAniversario === 0));
check('regua sumida 10 dias', regua.sumidos.some(
  (s) => s.nome === 'Maria Silva' && s.status === 'sumiu' && s.diasSemRegistrar === 10));
check('regua inadimplente valor', regua.inadimplentes.some(
  (i) => i.nome === 'Maria Silva' && i.valorCentavos === 14990));
const itemAniv = regua.aniversariantes.find((a) => a.nome === 'Maria Silva')!;
check('regua texto + wa.me manual', itemAniv.texto.includes('Maria')
  && (itemAniv.whatsappLink ?? '').startsWith('https://wa.me/5511999998888')
  && itemAniv.envioManual === true);
check('regua outro tenant vazia', (await cq.painelRetencao(userB)).aniversariantes.length === 0);

// Modelo editável do tenant muda o texto da régua
await cq.salvarModeloRetencao(userA, 'aniversario', 'Parabéns, {primeiro_nome}! — {academia}');
const regua2 = await cq.painelRetencao(userA);
check('modelo editado aplicado', regua2.aniversariantes[0].texto === 'Parabéns, Maria! — Academia A'
  && regua2.modelos.find((m) => m.tipo === 'aniversario')?.editado === true);

// Push interno da régua + anti-spam 3 dias
const push1 = await cq.enviarPushRetencao(userA, clienteMaria.id, 'aniversario');
check('push retencao enviado', Boolean(push1 && push1.enviado));
const push2 = await cq.enviarPushRetencao(userA, clienteMaria.id, 'aniversario');
check('push retencao anti-spam', Boolean(push2 && !push2.enviado));
check('push retencao outro tenant null',
  await cq.enviarPushRetencao(userB, clienteMaria.id, 'aniversario') === null);

// Estatísticas
const stats = await cq.estatisticasCaptacao(userA);
check('stats ativos e novos', stats.ativos === 1 && stats.novos30d >= 3);
check('stats inadimplencia', stats.inadimplencia.quantidade === 1
  && stats.inadimplencia.valorCentavos === 14990);
check('stats retencao sumido', stats.retencao.sumidos === 1 && stats.retencao.percentualRetidos === 0);
check('stats frequencia diario', stats.frequencia.registros30d === 1 && stats.frequencia.treinos30d === 1);
const statsB = await cq.estatisticasCaptacao(userB);
check('stats outro tenant zerada', statsB.clientesTotal === 0 && statsB.inadimplencia.quantidade === 0);

// Descartar
check('descartar lead', await cq.descartarCaptacao(userA, 'lead', leadSemData!.id));
check('descartar outro tenant nao', !(await cq.descartarCaptacao(userB, 'pre', pre!.id)));

await sql2.end();
console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
