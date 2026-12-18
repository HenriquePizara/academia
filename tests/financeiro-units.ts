// Uso: npx tsx tests/financeiro-units.ts
import {
  centavosInteiros, csvTransacoes, ehInadimplente, formatarCentavos,
  isFinanceiroTipo, mascararDestino, parseMes, parseValorCentavos,
  porCategoria, porCliente, resumoFinanceiro, transicaoValida,
  validarContestacao, validarSaque, validarTransacao,
} from '../src/lib/financeiro';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

check('tipo financeiro válido', isFinanceiroTipo('cobranca') && isFinanceiroTipo('decidir_saque'));
check('tipo financeiro inválido', !isFinanceiroTipo('transferir') && !isFinanceiroTipo(42));
check('valor "149,90" vira 14990 centavos', parseValorCentavos('149,90') === 14990);
check('valor "149.90" vira 14990', parseValorCentavos('149.90') === 14990);
check('valor "R$ 1.234,56" vira 123456', parseValorCentavos('R$ 1.234,56') === 123456);
check('valor número 149.9 vira 14990 sem float', parseValorCentavos(149.9) === 14990);
check('valor inteiro "500" vira 50000', parseValorCentavos('500') === 50000);
check('valor com 3 casas recusado (sem arredondar)', parseValorCentavos('10,999') === null);
check('valor zero/negativo recusado', parseValorCentavos('0,00') === null && parseValorCentavos('-5') === null);
check('centavos inteiros aceitos', centavosInteiros(14990) === 14990 && centavosInteiros('14990') === 14990);
check('centavos fracionados recusados', centavosInteiros(149.9) === null);
check('formatar centavos', formatarCentavos(123456) === 'R$ 1.234,56' && formatarCentavos(-500) === '-R$ 5,00');
check('mês válido/inválido', parseMes('2026-12') === '2026-12' && parseMes('2026-13') !== '2026-13');

const base = { categoria: 'Mensalidade', clienteId: 'c1', clienteNome: 'Maria', origem: 'MENSALIDADE', metodo: 'PIX', referenciaExterna: null, descricao: 'Mensalidade' };
const ts: any[] = [
  { ...base, tipo: 'RECEITA', valorCentavos: 14990, status: 'PAGO', vencimento: '2026-12-10', pagoEm: '2026-12-09' },
  { ...base, tipo: 'RECEITA', valorCentavos: 14990, status: 'PENDENTE', vencimento: '2026-12-20', pagoEm: null },
  { ...base, tipo: 'RECEITA', valorCentavos: 10000, status: 'PENDENTE', vencimento: '2026-11-10', pagoEm: null },
  { ...base, categoria: 'Aluguel', clienteId: null, clienteNome: null, tipo: 'DESPESA', valorCentavos: 50000, status: 'PAGO', vencimento: '2026-12-05', pagoEm: '2026-12-05' },
  { ...base, tipo: 'RECEITA', valorCentavos: 9999, status: 'CANCELADO', vencimento: '2026-12-10', pagoEm: null },
];
check('inadimplente é receita pendente vencida', ehInadimplente(ts[2], '2026-12-18') && !ehInadimplente(ts[1], '2026-12-18'));
const resumo = resumoFinanceiro(ts, '2026-12', '2026-12-18');
check('resumo recebido/despesas/saldo',
  resumo.recebido === 14990 && resumo.despesas === 50000 && resumo.saldo === -35010);
check('resumo a receber x vencido', resumo.aReceber === 14990 && resumo.vencido === 10000);
check('por categoria soma sem cancelado',
  porCategoria(ts).find((c) => c.chave === 'Mensalidade')?.recebido === 14990);
check('por cliente só com cliente',
  porCliente(ts).length === 1 && porCliente(ts)[0].pendente === 24990);
const csv = csvTransacoes(ts);
check('csv com cabeçalho e valor decimal',
  csv.startsWith('tipo;categoria;') && csv.includes('149,90') && csv.trim().split('\n').length === 6);
check('csv escapa ponto e vírgula',
  csvTransacoes([{ ...ts[0], descricao: 'a;b' }]).includes('"a;b"'));

check('destino com chave longa é mascarado',
  mascararDestino('Pix 11976729229') === 'Pix ••••9229');
check('destino CPF mascarado', mascararDestino('123.456.789-09') === '••••8909');
check('apelido sem dígitos passa', mascararDestino('Conta da academia') === 'Conta da academia');
check('transição transação válida/inválida',
  transicaoValida('transacao', 'PENDENTE', 'PAGO') && !transicaoValida('transacao', 'PAGO', 'PENDENTE')
  && transicaoValida('transacao', 'PAGO', 'ESTORNADO'));
check('transição saque exige aprovação antes de paga',
  !transicaoValida('saque', 'SOLICITADA', 'PAGA') && transicaoValida('saque', 'APROVADA', 'PAGA'));
check('transição contestação fechada não reabre',
  !transicaoValida('contestacao', 'GANHA', 'ABERTA') && transicaoValida('contestacao', 'ABERTA', 'EM_ANALISE'));

check('transação válida', validarTransacao({ tipo: 'DESPESA', categoria: 'Aluguel', descricao: 'Aluguel dez', valor: '500,00', status: 'PAGO' }).ok);
check('transação sem categoria inválida', !validarTransacao({ tipo: 'RECEITA', descricao: 'X', valor: '10,00' }).ok);
check('cobrança exige vencimento', !validarTransacao({ valor: '149,90' }, true).ok);
const cobranca = validarTransacao({ valor: '149,90', vencimento: '2026-12-20' }, true);
check('cobrança vira receita mensalidade pendente',
  cobranca.ok && cobranca.dados.tipo === 'RECEITA' && cobranca.dados.origem === 'MENSALIDADE'
  && cobranca.dados.status === 'PENDENTE' && cobranca.dados.valorCentavos === 14990);
const saque = validarSaque({ valor: '500,00', destino: 'Pix 11976729229' });
check('saque válido com destino mascarado',
  saque.ok && saque.dados.destinoMascarado === 'Pix ••••9229' && saque.dados.valorCentavos === 50000);
check('contestação válida', validarContestacao({ motivo: 'Não reconhece', valor: '149,90', prazo: '2026-12-25' }).ok);
check('contestação sem motivo inválida', !validarContestacao({ valor: '149,90' }).ok);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
