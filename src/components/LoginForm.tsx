import { useState } from 'react';

// Sem acesso demo de 1 clique: senha nenhuma mora no front-end (achado
// alto do QA de 18/12/2026). Contas demo entram digitando a credencial
// recebida fora do app, como qualquer usuário.
export default function LoginForm() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Só aparece quando o mesmo e-mail+senha existe em mais de uma
  // academia e o servidor pede o identificador (slug) do tenant.
  const [academiaSlug, setAcademiaSlug] = useState('');
  const [precisaAcademia, setPrecisaAcademia] = useState(false);

  const executarLogin = async (eEmail: string, eSenha: string, redirectUrl = '/app') => {
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: eEmail,
          senha: eSenha,
          ...(academiaSlug.trim() ? { academiaSlug: academiaSlug.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'ACADEMIA_NECESSARIA') setPrecisaAcademia(true);
        throw new Error(data.error || 'Erro ao entrar');
      }
      window.location.href = redirectUrl;
    } catch (err: any) {
      setError(err.message || 'Erro ao entrar');
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    await executarLogin(email, senha, '/app');
  };


  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6 shadow-2xl shadow-black/50">
        <div>
          <label htmlFor="login-email" className="block text-sm font-medium text-zinc-300 mb-1.5">
            E-mail
          </label>
          <input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full h-[52px] rounded-xl border border-white/10 bg-white/5 px-3.5 text-sm text-white placeholder-zinc-500 focus:border-brand focus:outline-none"
            placeholder="seu@email.com"
          />
        </div>
        <div>
          <label htmlFor="login-senha" className="block text-sm font-medium text-zinc-300 mb-1.5">
            Senha
          </label>
          <input
            id="login-senha"
            type="password"
            required
            autoComplete="current-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            className="w-full h-[52px] rounded-xl border border-white/10 bg-white/5 px-3.5 text-sm text-white placeholder-zinc-500 focus:border-brand focus:outline-none"
            placeholder="••••••••"
          />
        </div>

        {precisaAcademia && (
          <div>
            <label htmlFor="login-academia" className="block text-sm font-medium text-zinc-300 mb-1.5">
              Academia (identificador)
            </label>
            <input
              id="login-academia"
              type="text"
              required
              autoComplete="organization"
              value={academiaSlug}
              onChange={(e) => setAcademiaSlug(e.target.value)}
              className="w-full h-[52px] rounded-xl border border-white/10 bg-white/5 px-3.5 text-sm text-white placeholder-zinc-500 focus:border-brand focus:outline-none"
              placeholder="ex.: academia"
            />
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-sm text-red-300">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full h-[52px] rounded-xl bg-brand text-white font-bold text-sm hover:bg-brand-hover transition focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99]"
        >
          {loading ? 'Entrando...' : 'Entrar'}
        </button>


        <p className="text-center text-sm text-zinc-500 pt-2">
          Não tem conta?{' '}
          <a href="/register" className="text-white underline hover:text-zinc-300">
            Cadastre-se
          </a>
        </p>
      </form>
    </div>
  );
}
