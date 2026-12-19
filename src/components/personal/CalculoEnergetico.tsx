import { useState } from 'react';

// Fase B — cálculo energético: TMB (Mifflin-St Jeor / Harris-Benedict),
// fator de atividade, objetivo e meta de kcal/macros em g e g/kg,
// pré-preenchido com avaliação/cadastro do cliente. Pode alimentar a
// meta da dieta ativa.

const inputCls = 'rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-sm text-zinc-900';
const btnCls = 'rounded-xl bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-50';

export default function CalculoEnergetico({ clienteId, sexo, idade, pesoKg, alturaCm }: {
  clienteId: string;
  sexo: string | null;
  idade: number | null;
  pesoKg: number | null;
  alturaCm: number | null;
}) {
  const [form, setForm] = useState({
    equacao: 'MIFFLIN',
    sexo: sexo === 'FEMININO' ? 'FEMININO' : 'MASCULINO',
    idade: idade ?? '', pesoKg: pesoKg ?? '', alturaCm: alturaCm ?? '',
    fatorAtividade: '1.55', objetivo: 'MANUTENCAO',
    ajusteKcal: '', proteinaGkg: '', gorduraGkg: '',
    aplicarNaDieta: true,
  });
  const [resultado, setResultado] = useState<any>(null);
  const [status, setStatus] = useState('');
  const [enviando, setEnviando] = useState(false);
  const set = (campo: string, valor: unknown) =>
    setForm((f) => ({ ...f, [campo]: valor }));

  async function calcular() {
    setEnviando(true); setStatus('');
    try {
      const res = await fetch(`/api/personal/clientes/${clienteId}/nutricao`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          acao: 'calculo',
          dados: {
            ...form,
            idade: form.idade || null, pesoKg: form.pesoKg || null,
            alturaCm: form.alturaCm || null,
            ajusteKcal: form.ajusteKcal === '' ? null : Number(form.ajusteKcal),
            proteinaGkg: form.proteinaGkg === '' ? null : Number(form.proteinaGkg),
            gorduraGkg: form.gorduraGkg === '' ? null : Number(form.gorduraGkg),
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Erro no cálculo');
      setResultado(json.resultado);
      setStatus(json.resultado.dietaAtualizada
        ? 'Cálculo salvo e meta aplicada à dieta ativa. Recarregue para ver no editor.'
        : 'Cálculo salvo. Sem dieta ativa para aplicar a meta.');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Erro no cálculo');
    } finally { setEnviando(false); }
  }

  const campo = (rotulo: string, nome: string, tipo = 'number', passo?: string) => (
    <label className="text-xs font-semibold text-zinc-600">{rotulo}
      <input type={tipo} step={passo} value={(form as any)[nome]}
        onChange={(e) => set(nome, e.target.value)}
        className={`${inputCls} mt-1 block w-32`} />
    </label>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        <label className="text-xs font-semibold text-zinc-600">Equação (TMB)
          <select value={form.equacao} onChange={(e) => set('equacao', e.target.value)}
            className={`${inputCls} mt-1 block`}>
            <option value="MIFFLIN">Mifflin-St Jeor</option>
            <option value="HARRIS">Harris-Benedict</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-zinc-600">Sexo
          <select value={form.sexo} onChange={(e) => set('sexo', e.target.value)}
            className={`${inputCls} mt-1 block`}>
            <option value="MASCULINO">Masculino</option>
            <option value="FEMININO">Feminino</option>
          </select>
        </label>
        {campo('Idade (anos)', 'idade')}
        {campo('Peso (kg)', 'pesoKg', 'number', '0.1')}
        {campo('Altura (cm)', 'alturaCm')}
        <label className="text-xs font-semibold text-zinc-600">Fator de atividade
          <select value={form.fatorAtividade}
            onChange={(e) => set('fatorAtividade', e.target.value)}
            className={`${inputCls} mt-1 block`}>
            <option value="1.2">Sedentário (1,20)</option>
            <option value="1.375">Leve 1–3x/sem (1,375)</option>
            <option value="1.55">Moderado 3–5x/sem (1,55)</option>
            <option value="1.725">Intenso 6–7x/sem (1,725)</option>
            <option value="1.9">Atleta (1,90)</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-zinc-600">Objetivo
          <select value={form.objetivo} onChange={(e) => set('objetivo', e.target.value)}
            className={`${inputCls} mt-1 block`}>
            <option value="DEFICIT">Déficit (−500 kcal)</option>
            <option value="MANUTENCAO">Manutenção</option>
            <option value="SUPERAVIT">Superávit (+300 kcal)</option>
          </select>
        </label>
        {campo('Ajuste kcal (opcional)', 'ajusteKcal')}
        {campo('Proteína g/kg', 'proteinaGkg', 'number', '0.1')}
        {campo('Gordura g/kg', 'gorduraGkg', 'number', '0.1')}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.aplicarNaDieta}
          onChange={(e) => set('aplicarNaDieta', e.target.checked)} />
        Aplicar a meta na dieta ativa (alimenta o editor)
      </label>
      <button type="button" className={btnCls} disabled={enviando} onClick={() => void calcular()}>
        {enviando ? 'Calculando...' : 'Calcular e salvar'}
      </button>
      {resultado?.meta && (
        <div className="rounded-xl bg-zinc-50 p-4 text-sm">
          <p><strong>TMB:</strong> {resultado.meta.tmbKcal} kcal ·{' '}
            <strong>Gasto total:</strong> {resultado.meta.gastoTotalKcal} kcal ·{' '}
            <strong>Meta:</strong> {resultado.meta.metaKcal} kcal/dia</p>
          <p className="mt-1">
            Proteína {resultado.meta.proteinaG}g ({resultado.meta.proteinaGkg} g/kg) ·
            Carbo {resultado.meta.carboG}g ({resultado.meta.carboGkg} g/kg) ·
            Gordura {resultado.meta.gorduraG}g ({resultado.meta.gorduraGkg} g/kg) ·
            Fibra {resultado.meta.fibraG}g
          </p>
        </div>
      )}
      {status && <p className="text-sm font-semibold text-zinc-700" role="status">{status}</p>}
    </div>
  );
}
