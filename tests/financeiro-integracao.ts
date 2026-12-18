// Integração Fase 6 em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@127.0.0.1:PORTA/banco npx tsx tests/financeiro-integracao.ts
// Aplica as migrations 0000-0009 num banco vazio e exercita o financeiro.
// NUNCA apontar para produção: o script recusa hosts que não sejam locais.
// Nenhum dinheiro se move: saque é solicitação, contestação é registro.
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
check('migration 0009 aplicada', arquivos.some((f) => f.startsWith('0009')));
const tabelas = await sql`
  select table_name from information_schema.tables where table_schema = 'public'
  and table_name in ('transacoes_financeiras','solicitacoes_saque','contestacoes')`;
check('3 tabelas financeiras criadas', tabelas.length === 3);

const [acadA] = await sql`insert into academias (nome, slug) values ('Academia A','acad-a') returning id`;
const [acadB] = await sql`insert into academias (nome, slug) values ('Academia B','acad-b') returning id`;
async function usuario(academiaId: string, email: string, nome: string, role: string) {
  const [row] = await sql`
    insert into users (academia_id, email, nome, role)
    values (${academiaId}, ${email}, ${nome}, ${role}) returning id`;
  return row.id as string;
}
const adminA = await usuario(acadA.id, 'admin@a.com', 'Admin A', 'admin');
const personalA = await usuario(acadA.id, 'personal@a.com', 'Carlos Personal', 'personal');
const personalA2 = await usuario(acadA.id, 'personal2@a.com', 'Personal A2', 'personal');
const alunoA = await usuario(acadA.id, 'aluno@a.com', 'Maria Silva', 'aluno');
const alunoA2 = await usuario(acadA.id, 'aluno2@a.com', 'João Souza', 'aluno');
const adminB = await usuario(acadB.id, 'admin@b.com', 'Admin B', 'admin');
const [clienteRow] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, etapa)
  values (${acadA.id}, ${alunoA}, ${personalA}, 'Maria Silva', 'maria@exemplo.com', 'EM_ACOMPANHAMENTO')
  returning id`;
const clienteId = clienteRow.id as string;
const [cliente2Row] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, etapa)
  values (${acadA.id}, ${alunoA2}, ${personalA2}, 'João Souza', 'joao@exemplo.com', 'EM_ACOMPANHAMENTO')
  returning id`;
const cliente2Id = cliente2Row.id as string;
// Pedido existente (leitura/vínculo): checkout continua fonte de verdade.
const [produto] = await sql`
  insert into produtos (academia_id, nome, tipo, status)
  values (${acadA.id}, 'Plano mensal', 'PLANO', 'ATIVO') returning id`;
const [pedido] = await sql`
  insert into pedidos (academia_id, produto_id, aluno_id, comprador_nome, comprador_email,
    status, valor_bruto_centavos, valor_centavos, referencia_externa)
  values (${acadA.id}, ${produto.id}, ${alunoA}, 'Maria Silva', 'maria@exemplo.com',
    'PENDENTE', 14990, 14990, 'pedido-teste-1') returning id`;
await sql.end();

const q = await import('../src/lib/financeiro-queries');
const userAdmin = { id: adminA, role: 'admin' as const, academiaId: acadA.id, nome: 'Admin A' };
const userPersonal = { id: personalA, role: 'personal' as const, academiaId: acadA.id, nome: 'Carlos Personal' };
const userOutro = { id: personalA2, role: 'personal' as const, academiaId: acadA.id, nome: 'Personal A2' };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id, nome: 'Maria Silva' };
const userAluno2 = { id: alunoA2, role: 'aluno' as const, academiaId: acadA.id, nome: 'João Souza' };
const userB = { id: adminB, role: 'admin' as const, academiaId: acadB.id, nome: 'Admin B' };
const hoje = new Date().toISOString().slice(0, 10);
const mes = hoje.slice(0, 7);
const vencida = '2020-01-10';

// Cobrança/mensalidade + inadimplência + marcar paga
const cobranca: any = await q.criarFinanceiro(userPersonal, 'cobranca', {
  clienteId, valor: '149,90', vencimento: vencida, descricao: 'Mensalidade vencida',
});
check('cobrança criada em centavos pendente',
  cobranca?.valorCentavos === 14990 && cobranca?.status === 'PENDENTE'
  && cobranca?.origem === 'MENSALIDADE');
let fin = await q.getFinanceiro(userPersonal, mes);
check('cobrança vencida é inadimplência',
  fin.inadimplentes.length === 1 && fin.relatorio.vencido === 14990);
const paga: any = await q.criarFinanceiro(userPersonal, 'marcar_paga',
  { transacaoId: cobranca.id, metodo: 'PIX' });
check('marcar paga com data de hoje', paga?.status === 'PAGO' && paga?.pagoEm === hoje);
fin = await q.getFinanceiro(userPersonal, mes);
check('relatório recebido do mês', fin.relatorio.recebido === 14990 && fin.inadimplentes.length === 0);
let repagou = false;
try { await q.criarFinanceiro(userPersonal, 'marcar_paga', { transacaoId: cobranca.id }); }
catch { repagou = true; }
check('transação paga não paga de novo', repagou);
const estornada: any = await q.criarFinanceiro(userAdmin, 'estornar_transacao',
  { transacaoId: cobranca.id });
check('estorno de paga', estornada?.status === 'ESTORNADO');

// Transação manual: despesa do admin sem cliente; personal sem cliente não lança
const despesa: any = await q.criarFinanceiro(userAdmin, 'transacao', {
  tipo: 'DESPESA', categoria: 'Aluguel', descricao: 'Aluguel do mês',
  valor: '500,00', status: 'PAGO', metodo: 'TRANSFERENCIA', vencimento: hoje,
});
check('despesa do admin sem cliente', despesa?.valorCentavos === 50000 && despesa?.clienteId === null);
let personalSemCliente = false;
try {
  await q.criarFinanceiro(userPersonal, 'transacao', {
    tipo: 'DESPESA', categoria: 'X', descricao: 'X', valor: '10,00',
  });
} catch { personalSemCliente = true; }
check('personal sem cliente não lança', personalSemCliente);
check('personal de outro cliente não lança nele',
  (await q.criarFinanceiro(userOutro, 'cobranca',
    { clienteId, valor: '10,00', vencimento: hoje })) === null);

// Vínculo com pedido existente + leitura sem duplicar
const doPedido: any = await q.criarFinanceiro(userAdmin, 'transacao', {
  tipo: 'RECEITA', categoria: 'Plano', descricao: 'Pedido plano mensal',
  valorCentavos: 14990, origem: 'PEDIDO', pedidoId: pedido.id, clienteId,
  status: 'PENDENTE', vencimento: hoje,
});
check('transação vinculada ao pedido', doPedido?.pedidoId === pedido.id);
const finAdmin = await q.getFinanceiro(userAdmin, mes);
check('admin lê pedidos sem duplicar no livro',
  finAdmin.pedidos.length === 1 && finAdmin.transacoes.length === 3);
check('relatório por categoria/cliente',
  finAdmin.porCategoria.some((c: any) => c.chave === 'Aluguel' && c.despesas === 50000)
  && finAdmin.porCliente.some((c: any) => c.chave === 'Maria Silva'));

// Saque: personal solicita (destino mascarado), só admin decide
const saque: any = await q.criarFinanceiro(userPersonal, 'saque', {
  valor: '300,00', destino: 'Pix 11976729229',
});
check('saque solicitado com destino mascarado',
  saque?.status === 'SOLICITADA' && saque?.destinoMascarado === 'Pix ••••9229'
  && !String(saque?.destinoMascarado).includes('11976729229'));
let personalAprovou = false;
try {
  await q.criarFinanceiro(userPersonal, 'decidir_saque', { saqueId: saque.id, status: 'APROVADA' });
} catch { personalAprovou = true; }
check('personal não aprova saque', personalAprovou);
let pulouEtapa = false;
try {
  await q.criarFinanceiro(userAdmin, 'decidir_saque', { saqueId: saque.id, status: 'PAGA' });
} catch { pulouEtapa = true; }
check('saque não pula aprovação', pulouEtapa);
const aprovado: any = await q.criarFinanceiro(userAdmin, 'decidir_saque',
  { saqueId: saque.id, status: 'APROVADA' });
check('admin aprova saque registrando aprovador',
  aprovado?.status === 'APROVADA' && aprovado?.aprovadorId === adminA);
const saquePago: any = await q.criarFinanceiro(userAdmin, 'decidir_saque',
  { saqueId: saque.id, status: 'PAGA' });
check('admin marca saque pago manualmente', saquePago?.status === 'PAGA');

// Contestação: registro, fluxo de status, vínculo
const contestacao: any = await q.criarFinanceiro(userPersonal, 'contestacao', {
  clienteId, transacaoId: doPedido.id, motivo: 'Cliente alega não reconhecer',
  valor: '149,90', prazo: '2026-12-25', referenciaExterna: 'cb-123',
});
check('contestação registrada aberta vinculada',
  contestacao?.status === 'ABERTA' && contestacao?.transacaoId === doPedido.id
  && contestacao?.clienteId === clienteId);
const emAnalise: any = await q.criarFinanceiro(userAdmin, 'atualizar_contestacao',
  { contestacaoId: contestacao.id, status: 'EM_ANALISE' });
check('contestação em análise', emAnalise?.status === 'EM_ANALISE');
const ganha: any = await q.criarFinanceiro(userAdmin, 'atualizar_contestacao',
  { contestacaoId: contestacao.id, status: 'GANHA' });
check('contestação ganha com data de resolução',
  ganha?.status === 'GANHA' && Boolean(ganha?.resolvidaEm));

// Aluno: só o dele, não lança
const finAluno = await q.getFinanceiro(userAluno, mes);
check('aluno vê só transações dele',
  finAluno.transacoes.length === 2
  && finAluno.transacoes.every((t: any) => t.clienteId === clienteId));
check('aluno vê pedido dele e contestação dele',
  finAluno.pedidos.length === 1 && finAluno.contestacoes.length === 1);
check('aluno não vê saques', finAluno.saques.length === 0);
let alunoLancou = false;
try {
  await q.criarFinanceiro(userAluno, 'transacao',
    { tipo: 'RECEITA', categoria: 'X', descricao: 'X', valor: '10,00', clienteId });
} catch { alunoLancou = true; }
check('aluno não lança transação', alunoLancou);
const finAluno2 = await q.getFinanceiro(userAluno2, mes);
check('outro aluno não vê financeiro alheio',
  finAluno2.transacoes.length === 0 && finAluno2.pedidos.length === 0);

// Personal não vê despesa sem cliente nem cliente do outro
const finPersonal = await q.getFinanceiro(userPersonal, mes);
check('personal não vê despesa do tenant sem cliente',
  finPersonal.transacoes.every((t: any) => t.clienteId === clienteId));
check('outro personal não movimenta transação alheia',
  (await q.criarFinanceiro(userOutro, 'cancelar_transacao',
    { transacaoId: doPedido.id })) === null);

// Exclusão só de aberto; cancelamento
const temporaria: any = await q.criarFinanceiro(userAdmin, 'cobranca',
  { clienteId: cliente2Id, valor: '10,00', vencimento: hoje });
check('excluir cobrança pendente', await q.excluirFinanceiro(userAdmin, 'transacao', temporaria.id));
check('não exclui transação paga/estornada',
  !(await q.excluirFinanceiro(userAdmin, 'transacao', cobranca.id)));
const cancelada: any = await q.criarFinanceiro(userAdmin, 'cancelar_transacao',
  { transacaoId: doPedido.id });
check('cancelar pendente', cancelada?.status === 'CANCELADO');

// Isolamento cross-tenant
const finB = await q.getFinanceiro(userB, mes);
check('outro tenant vê financeiro vazio',
  finB.transacoes.length === 0 && finB.saques.length === 0
  && finB.contestacoes.length === 0 && finB.pedidos.length === 0);
check('outro tenant não decide saque alheio',
  (await q.criarFinanceiro(userB, 'decidir_saque',
    { saqueId: saque.id, status: 'RECUSADA' })) === null);
check('outro tenant não exclui contestação alheia',
  !(await q.excluirFinanceiro(userB, 'contestacao', contestacao.id)));
check('mercado pago declarado não configurado', finAdmin.mercadoPagoConfigurado === false);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
