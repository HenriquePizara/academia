import { useState } from 'react';

export default function RegisterForm() {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [telefone, setTelefone] = useState('');
  const [consentimentoTelefone, setConsentimentoTelefone] = useState(false);

  // Máscara simples: (11) 97672-9229 — só formata na tela, o valor
  // guardado é normalizado no servidor.
  const mascararTelefone = (valor: string) => {
    const d = valor.replace(/\D/g, '').slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  };
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome,
          email,
          senha,
          telefone: telefone.trim() || undefined,
          consentimentoTelefone: telefone.trim() ? consentimentoTelefone : false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao criar conta');
      window.location.href = '/app';
    } catch (err: any) {
      setError(err.message || 'Erro ao criar conta');
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
      <div>
        <label htmlFor="reg-nome" className="block text-sm font-medium text-zinc-300 mb-1.5">Nome completo</label>
        <input
          id="reg-nome"
          type="text"
          required
          minLength={2}
          autoComplete="name"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          className="w-full h-12 rounded-lg border border-white/10 bg-white/5 px-3.5 text-sm text-white placeholder-zinc-500 focus:border-brand focus:outline-none"
          placeholder="Seu nome"
        />
      </div>
      <div>
        <label htmlFor="reg-email" className="block text-sm font-medium text-zinc-300 mb-1.5">E-mail</label>
        <input
          id="reg-email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full h-12 rounded-lg border border-white/10 bg-white/5 px-3.5 text-sm text-white placeholder-zinc-500 focus:border-brand focus:outline-none"
          placeholder="seu@email.com"
        />
      </div>
      <div>
        <label htmlFor="reg-telefone" className="block text-sm font-medium text-zinc-300 mb-1.5">WhatsApp (opcional)</label>
        <input
          id="reg-telefone"
          type="tel"
          autoComplete="tel"
          value={telefone}
          onChange={(e) => setTelefone(mascararTelefone(e.target.value))}
          className="w-full h-12 rounded-lg border border-white/10 bg-white/5 px-3.5 text-sm text-white placeholder-zinc-500 focus:border-brand focus:outline-none"
          placeholder="(11) 97672-9229"
        />
        <p className="mt-1 text-xs text-zinc-500">Para receber avisos sobre treinos no WhatsApp.</p>
      </div>
      {telefone.trim() !== '' && (
        <label className="flex items-start gap-2 text-xs text-zinc-400">
          <input
            type="checkbox"
            required
            checked={consentimentoTelefone}
            onChange={(e) => setConsentimentoTelefone(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-red-600"
          />
          <span>
            Autorizo a academia a me contatar pelo WhatsApp neste telefone, para avisos sobre treinos. Posso revogar quando quiser. (LGPD)
          </span>
        </label>
      )}
      <div>
        <label htmlFor="reg-senha" className="block text-sm font-medium text-zinc-300 mb-1.5">Senha</label>
        <input
          id="reg-senha"
          type="password"
          required
          minLength={6}
          autoComplete="new-password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          className="w-full h-12 rounded-lg border border-white/10 bg-white/5 px-3.5 text-sm text-white placeholder-zinc-500 focus:border-brand focus:outline-none"
          placeholder="Mínimo 6 caracteres"
        />
      </div>
      {error && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-sm text-red-300">
          {error}
        </div>
      )}
      <button
        type="submit"
        disabled={loading}
        className="w-full h-12 rounded-lg bg-brand text-white font-bold text-sm hover:bg-brand-hover transition focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {loading ? 'Criando conta...' : 'Criar conta'}
      </button>
      <p className="text-center text-sm text-zinc-500">
        Já tem conta?{' '}
        <a href="/login" className="text-white underline hover:text-zinc-300">
          Entrar
        </a>
      </p>
    </form>
  );
}
