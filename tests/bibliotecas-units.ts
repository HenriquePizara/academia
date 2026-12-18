// Uso: npx tsx tests/bibliotecas-units.ts
import {
  desafioStatus, isBibliotecaTipo, isModeloTipo, periodoValido, progressoPct,
} from '../src/lib/bibliotecas';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

check('tipo de modelo válido', isModeloTipo('TREINO') && isModeloTipo('DIETA') && isModeloTipo('CARDIO'));
check('tipo de modelo inválido', !isModeloTipo('treino') && !isModeloTipo(null));
check('tipo de biblioteca válido', isBibliotecaTipo('modelo') && isBibliotecaTipo('desafio_participante'));
check('tipo de biblioteca inválido', !isBibliotecaTipo('aplicar_modelo') && !isBibliotecaTipo(42));
check('progresso metade da meta', progressoPct(10, 20) === 50);
check('progresso com vírgula', progressoPct('7,5', '10') === 75);
check('progresso acima da meta trava em 100', progressoPct(30, 20) === 100);
check('progresso sem meta', progressoPct(10, null) === null && progressoPct(10, 0) === null);
check('progresso inválido', progressoPct('abc', 20) === null);
check('desafio futuro', desafioStatus('2027-01-01', '2027-01-31', '2026-12-18') === 'futuro');
check('desafio ativo', desafioStatus('2026-12-01', '2026-12-31', '2026-12-18') === 'ativo');
check('desafio encerrado', desafioStatus('2026-11-01', '2026-11-30', '2026-12-18') === 'encerrado');
check('desafio sem datas é ativo', desafioStatus(null, null, '2026-12-18') === 'ativo');
check('período válido', periodoValido('2026-12-01', '2026-12-31') && periodoValido(null, '2026-12-31'));
check('período invertido inválido', !periodoValido('2026-12-31', '2026-12-01'));

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
