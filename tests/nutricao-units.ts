// Uso: npx tsx tests/nutricao-units.ts
import {
  calcularMeta, combinaBusca, idadeDe, macrosPorGramas, normalizarBusca,
  pctDaMeta, somarMacrosFibra, substitutosEquivalentes, tmb,
} from '../src/lib/nutricao';
import { ALIMENTOS_SEED } from '../src/lib/alimentos-seed';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

// TMB Mifflin: homem 80kg 180cm 30a = 800+1125-150+5 = 1780
check('TMB Mifflin homem', tmb('MIFFLIN', 'MASCULINO', 80, 180, 30) === 1780);
// Mulher 60kg 165cm 30a = 600+1031.25-150-161 = 1320
check('TMB Mifflin mulher', tmb('MIFFLIN', 'FEMININO', 60, 165, 30) === 1320);
// Harris homem 80/180/30 = 88.362+1071.76+863.82-170.31 = 1854
check('TMB Harris homem', tmb('HARRIS', 'MASCULINO', 80, 180, 30) === 1854);
check('TMB Harris mulher > Mifflin mulher',
  tmb('HARRIS', 'FEMININO', 60, 165, 30) > tmb('MIFFLIN', 'FEMININO', 60, 165, 30));

const meta = calcularMeta({
  equacao: 'MIFFLIN', sexo: 'MASCULINO', pesoKg: 80, alturaCm: 180,
  idade: 30, fatorAtividade: 1.55, objetivo: 'DEFICIT',
});
check('gasto total', meta.gastoTotalKcal === Math.round(1780 * 1.55));
check('meta deficit -500', meta.metaKcal === meta.gastoTotalKcal - 500);
check('proteina 2.2 g/kg no deficit', meta.proteinaG === 176 && meta.proteinaGkg === 2.2);
check('gordura 0.8 g/kg', meta.gorduraG === 64);
check('carbo fecha as kcal',
  Math.abs(meta.proteinaG * 4 + meta.carboG * 4 + meta.gorduraG * 9 - meta.metaKcal) <= 4);
check('fibra 14g/1000kcal', meta.fibraG === Math.max(25, Math.round(meta.metaKcal / 1000 * 14)));

const manutencao = calcularMeta({
  equacao: 'MIFFLIN', sexo: 'FEMININO', pesoKg: 60, alturaCm: 165,
  idade: 30, fatorAtividade: 1.2, objetivo: 'MANUTENCAO',
});
check('manutencao sem ajuste', manutencao.metaKcal === manutencao.gastoTotalKcal);
check('piso de seguranca 1200', calcularMeta({
  equacao: 'MIFFLIN', sexo: 'FEMININO', pesoKg: 45, alturaCm: 150,
  idade: 60, fatorAtividade: 1.2, objetivo: 'DEFICIT', ajusteKcal: -1500,
}).metaKcal === 1200);
check('superavit +300', calcularMeta({
  equacao: 'MIFFLIN', sexo: 'MASCULINO', pesoKg: 80, alturaCm: 180,
  idade: 30, fatorAtividade: 1.55, objetivo: 'SUPERAVIT',
}).metaKcal === meta.gastoTotalKcal + 300);

check('idade', idadeDe('1996-12-19', new Date('2026-12-19T12:00:00')) === 30);
check('idade antes do aniversario',
  idadeDe('1996-12-20', new Date('2026-12-19T12:00:00')) === 29);
check('idade invalida', idadeDe(null) === null && idadeDe('abc') === null);

const frango = { kcal: '159', proteinaG: '32', carboG: '0', gorduraG: '2.5', fibraG: '0', porcaoGramas: 100 };
const m150 = macrosPorGramas(frango, 150);
check('macros por gramas', m150.kcal === 238.5 && m150.proteinaG === 48);
const aveia = { kcal: 394, proteinaG: 13.9, carboG: 66.6, gorduraG: 8.5, fibraG: 9.1, porcaoGramas: 100 };
check('fibra por gramas', macrosPorGramas(aveia, 50).fibraG === 4.6);
check('soma com fibra', somarMacrosFibra([m150, macrosPorGramas(aveia, 50)]).fibraG === 4.6);

check('busca sem acento', combinaBusca('Peito de frango grelhado', 'frango')
  && combinaBusca('Açaí (polpa)', 'acai') && !combinaBusca('Arroz branco', 'frango'));
check('normalizar', normalizarBusca('  Muçarela ') === 'mucarela');
check('pct da meta', pctDaMeta(1500, 2000) === 75 && pctDaMeta(100, null) === null);

const subs = substitutosEquivalentes(
  { id: 'a', categoria: 'Proteínas', ...frango }, 150,
  [
    { id: 'b', nome: 'Tilápia', categoria: 'Proteínas', kcal: 128, proteinaG: 26.2, carboG: 0, gorduraG: 2.7, fibraG: 0, porcaoGramas: 100 },
    { id: 'c', nome: 'Arroz', categoria: 'Cereais', kcal: 128, proteinaG: 2.5, carboG: 28, gorduraG: 0.2, fibraG: 1.6, porcaoGramas: 100 },
    { id: 'a', nome: 'Frango', categoria: 'Proteínas', ...frango },
  ]);
check('substituto mesma categoria', subs.length === 1 && subs[0].nome === 'Tilápia');
check('substituto mantem kcal', Math.abs(subs[0].kcal - 238.5) <= 2 && subs[0].gramas === 186);

check('seed >= 100 alimentos', ALIMENTOS_SEED.length >= 100);
check('seed sem duplicados',
  new Set(ALIMENTOS_SEED.map((a) => a[0])).size === ALIMENTOS_SEED.length);
check('seed macros plausiveis', ALIMENTOS_SEED.every((a) =>
  a[2] >= 0 && a[2] <= 900 && a[3] >= 0 && a[4] >= 0 && a[5] >= 0 && a[6] >= 0 && a[8] > 0));

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
