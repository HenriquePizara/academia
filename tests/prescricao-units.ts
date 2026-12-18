// Uso: npx tsx tests/prescricao-units.ts
import {
  imc, inteiroNaFaixa, isRegistroTipo, macrosDoItem, numeroNaFaixa,
  parseData, parseHorario, parseNumero, somarMacros, textoLimpo, urlValida,
  variacao,
} from '../src/lib/prescricao';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

check('número vírgula', parseNumero('1,5') === 1.5);
check('número vazio', parseNumero('') === null && parseNumero(null) === null);
check('número inválido', parseNumero('abc') === null);
check('faixa dentro', numeroNaFaixa('80,5', 20, 400) === 80.5);
check('faixa fora', numeroNaFaixa(500, 20, 400) === null);
check('inteiro arredonda', inteiroNaFaixa('4.6', 1, 5) === 5);
check('inteiro fora', inteiroNaFaixa(9, 1, 5) === null);
check('data ISO', parseData('2026-12-18') === '2026-12-18');
check('data BR', parseData('18/12/2026') === '2026-12-18');
check('data inexistente', parseData('31/02/2026') === null);
check('horário normaliza', parseHorario('7:30') === '07:30');
check('horário inválido', parseHorario('25:00') === null && parseHorario('abc') === null);
check('texto limpo', textoLimpo('  oi  ', 10) === 'oi' && textoLimpo('   ', 10) === null);
check('url https', urlValida('https://exemplo.com/foto.jpg') !== null);
check('url javascript recusada', urlValida('javascript:alert(1)') === null);
check('tipo válido', isRegistroTipo('avaliacao') && !isRegistroTipo('treino'));

const frango = { kcal: '165', proteinaG: '31', carboG: '0', gorduraG: '3.6' };
const item = macrosDoItem(frango, '1.5');
check('macros do item 1,5 porção', item.kcal === 247.5 && item.proteinaG === 46.5);
const soma = somarMacros([item, macrosDoItem(frango, 1)]);
check('soma de macros', soma.kcal === 412.5 && soma.proteinaG === 77.5);
check('imc', imc(80, 180) === 24.7);
check('imc sem altura', imc(80, null) === null);
check('variação peso', variacao('79.5', '80.5') === -1);
check('variação sem anterior', variacao(80, null) === null);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
