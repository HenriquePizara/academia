// Testes de unidade do módulo de telefone (coleta com consentimento LGPD).
// Uso: npx tsx tests/telefone-units.ts
import {
  normalizarTelefone,
  telefoneValido,
  formatarTelefone,
  buildWhatsAppLinkParaAluno,
  soDigitos,
} from '../src/lib/telefone';

let pass = 0;
let fail = 0;
function check(nome: string, cond: boolean, detalhe = '') {
  if (cond) {
    pass += 1;
    console.log(`ok - ${nome}`);
  } else {
    fail += 1;
    console.log(`FALHOU - ${nome} ${detalhe}`);
  }
}

check('soDigitos limpa máscara', soDigitos('(11) 97672-9229') === '11976729229');
check('soDigitos vazio vira null', soDigitos('') === null);
check('soDigitos null vira null', soDigitos(null) === null);
check('normalizar 11 dígitos ganha 55', normalizarTelefone('(11) 97672-9229') === '5511976729229');
check('normalizar 10 dígitos ganha 55', normalizarTelefone('(11) 3672-9229') === '551136729229');
check('normalizar já com 55 mantém', normalizarTelefone('5511976729229') === '5511976729229');
check('normalizar curto vira null', normalizarTelefone('12345') === null);
check('normalizar vazio vira null', normalizarTelefone('') === null);
check('telefoneValido aceita vazio', telefoneValido('') === true);
check('telefoneValido aceita válido', telefoneValido('(11) 97672-9229') === true);
check('telefoneValido rejeita curto', telefoneValido('123') === false);
check('formatar 11 dígitos', formatarTelefone('5511976729229') === '(11) 97672-9229');
check('formatar 10 dígitos', formatarTelefone('1136729229') === '(11) 3672-9229');
check('formatar vazio vira null', formatarTelefone(null) === null);
check(
  'link wa.me por aluno',
  buildWhatsAppLinkParaAluno('(11) 97672-9229', 'Olá!') ===
    'https://wa.me/5511976729229?text=Ol%C3%A1!',
);
check(
  'link sem telefone vira null',
  buildWhatsAppLinkParaAluno(null, 'Olá!') === null,
);
check(
  'link com telefone inválido vira null',
  buildWhatsAppLinkParaAluno('123', 'Olá!') === null,
);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
