// Telefone do usuário — coleta com consentimento LGPD (08/12/2026).
//
// O telefone é OPCIONAL e serve só para o contato manual via WhatsApp:
// personal/admin clicam no link wa.me do aluno, nada é enviado sozinho.
// Formato livre na entrada, com máscara simples na tela; aqui dentro o
// valor é normalizado para só dígitos (com DDI 55 quando for brasileiro).

/** Só dígitos, ou null quando vazio. */
export function soDigitos(telefone: string | null | undefined): string | null {
  if (!telefone) return null;
  const digitos = telefone.replace(/\D/g, '');
  return digitos || null;
}

/**
 * Normaliza para o formato do wa.me: só dígitos, com DDI 55 quando o
 * número é brasileiro sem DDI (10 ou 11 dígitos). Devolve null quando
 * não dá para interpretar como telefone válido.
 */
export function normalizarTelefone(telefone: string | null | undefined): string | null {
  const digitos = soDigitos(telefone);
  if (!digitos) return null;
  if (digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13)) {
    return digitos;
  }
  if (digitos.length === 10 || digitos.length === 11) {
    return `55${digitos}`;
  }
  return null;
}

/** Verdadeiro quando o valor é vazio ou normaliza para um telefone válido. */
export function telefoneValido(telefone: string | null | undefined): boolean {
  if (!telefone || !telefone.trim()) return true;
  return normalizarTelefone(telefone) !== null;
}

/** Máscara simples para exibição: (11) 97672-9229 ou (11) 7672-9229. */
export function formatarTelefone(telefone: string | null | undefined): string | null {
  const digitos = soDigitos(telefone);
  if (!digitos) return null;
  const local = digitos.startsWith('55') ? digitos.slice(2) : digitos;
  if (local.length === 11) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  if (local.length === 10) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  }
  return telefone ?? null;
}

/** Link wa.me manual para o telefone do aluno, ou null sem telefone válido. */
export function buildWhatsAppLinkParaAluno(
  telefone: string | null | undefined,
  mensagem: string,
): string | null {
  const normalizado = normalizarTelefone(telefone);
  if (!normalizado) return null;
  return `https://wa.me/${normalizado}?text=${encodeURIComponent(mensagem)}`;
}
