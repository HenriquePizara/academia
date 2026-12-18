// Uso: npx tsx tests/comercial-units.ts
import {
  normalizarCodigoCupom, motivoRecusaCupom, calcularDescontoCentavos,
  totalPedidoCentavos, buildPedidoExternalReference, parsePedidoIdFromExternalReference,
  vigenciaAssinatura, formatarReais, carrinhoAbandonado,
} from '../src/lib/comercial';
let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}
check('cupom normaliza', normalizarCodigoCupom(' bem vindo10 ') === 'BEMVINDO10');
check('desconto percentual', calcularDescontoCentavos(10000, { tipo: 'PERCENTUAL', valor: 10 }) === 1000);
check('desconto fixo teto no bruto', calcularDescontoCentavos(5000, { tipo: 'FIXO', valor: 9000 }) === 5000);
check('sem cupom desconto zero', calcularDescontoCentavos(5000, null) === 0);
check('total nunca negativo', totalPedidoCentavos(5000, 9000) === 0);
const base = { tipo: 'PERCENTUAL' as const, valor: 10, usos: 0, ativo: true };
check('cupom vencido recusa', motivoRecusaCupom({ ...base, validade: '2026-01-01' }, 'p1', '2026-12-17') === 'Cupom vencido');
check('cupom esgotado recusa', motivoRecusaCupom({ ...base, limiteUsos: 2, usos: 2 }, 'p1', '2026-12-17') === 'Cupom esgotado');
check('cupom outro produto recusa', motivoRecusaCupom({ ...base, produtoId: 'p2' }, 'p1', '2026-12-17') !== null);
check('cupom válido aceita', motivoRecusaCupom(base, 'p1', '2026-12-17') === null);
const id = '123e4567-e89b-12d3-a456-426614174000';
check('referencia pedido ida e volta', parsePedidoIdFromExternalReference(buildPedidoExternalReference(id)) === id);
check('referencia academia nao e pedido', parsePedidoIdFromExternalReference(`academia-${id}`) === null);
const v = vigenciaAssinatura(new Date('2026-12-17T12:00:00Z'), 30);
check('vigencia 30 dias', v.inicioISO === '2026-12-17' && v.fimISO === '2027-01-16');
check('formatar reais', formatarReais(14990).includes('149,90'));
check('carrinho abandonado apos 60min', carrinhoAbandonado(new Date('2026-12-17T10:00:00Z'), new Date('2026-12-17T11:01:00Z')));
check('carrinho recente nao abandonado', !carrinhoAbandonado(new Date('2026-12-17T10:30:00Z'), new Date('2026-12-17T11:00:00Z')));
console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
