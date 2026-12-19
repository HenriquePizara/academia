import { useEffect, useMemo, useRef, useState } from 'react';

// Fase B — editor de dieta nível WebDiet: refeições ordenáveis com
// horário, busca de alimento com autocomplete (base brasileira + próprios
// da academia), gramas/medida caseira, substitutos equivalentes, macros
// por item/refeição e total vs meta, duplicar/modelo/favorito, ativar no
// app do aluno e salvamento automático (debounce) + botão explícito.

interface AlimentoBusca {
  id: string; nome: string; categoria: string | null; fonte: string;
  proprio: boolean; porcaoGramas: number;
  medidaCaseira: string | null; medidaCaseiraGramas: number | null;
  kcal: number; proteinaG: number; carboG: number; gorduraG: number; fibraG: number;
}
interface Substituto { alimentoId: string; nome: string; gramas: number; kcal: number }
interface Item {
  alimentoId: string; nome: string; gramas: number;
  medidaCaseira: string; substitutos: Substituto[];
  kcal100: number; proteina100: number; carbo100: number; gordura100: number; fibra100: number;
  medidaNome: string | null; medidaGramas: number | null;
}
interface Refeicao { nome: string; horario: string; itens: Item[] }
interface PlanoInicial {
  id: string; titulo: string; objetivo: string | null; ativo: boolean;
  kcalMeta: number | null; proteinaMetaG: number | null; carboMetaG: number | null;
  gorduraMetaG: number | null; fibraMetaG: number | null;
  refeicoes: Array<{
    nome: string; horario: string | null;
    itens: Array<{
      alimentoId: string; alimentoNome: string; gramas: number | null;
      quantidade: string; medidaCaseira: string | null; substitutos: unknown;
      macros: { kcal: number; proteinaG: number; carboG: number; gorduraG: number; fibraG: number } | null;
    }>;
  }>;
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const macrosItem = (i: Item) => {
  const f = i.gramas / 100;
  return {
    kcal: r1(i.kcal100 * f), proteinaG: r1(i.proteina100 * f),
    carboG: r1(i.carbo100 * f), gorduraG: r1(i.gordura100 * f), fibraG: r1(i.fibra100 * f),
  };
};
const soma = (itens: Item[]) => itens.reduce((a, i) => {
  const m = macrosItem(i);
  return {
    kcal: r1(a.kcal + m.kcal), proteinaG: r1(a.proteinaG + m.proteinaG),
    carboG: r1(a.carboG + m.carboG), gorduraG: r1(a.gorduraG + m.gorduraG),
    fibraG: r1(a.fibraG + m.fibraG),
  };
}, { kcal: 0, proteinaG: 0, carboG: 0, gorduraG: 0, fibraG: 0 });

const REFEICOES_PADRAO: Refeicao[] = [
  { nome: 'Café da manhã', horario: '07:00', itens: [] },
  { nome: 'Almoço', horario: '12:00', itens: [] },
  { nome: 'Lanche da tarde', horario: '16:00', itens: [] },
  { nome: 'Jantar', horario: '19:30', itens: [] },
];

function itemDoPlano(i: PlanoInicial['refeicoes'][number]['itens'][number]): Item {
  const gramas = i.gramas ?? Math.round(Number(i.quantidade || 1) * 100);
  const f = gramas > 0 ? 100 / gramas : 0;
  return {
    alimentoId: i.alimentoId, nome: i.alimentoNome, gramas,
    medidaCaseira: i.medidaCaseira ?? '',
    substitutos: Array.isArray(i.substitutos) ? (i.substitutos as Substituto[]) : [],
    kcal100: r1((i.macros?.kcal ?? 0) * f), proteina100: r1((i.macros?.proteinaG ?? 0) * f),
    carbo100: r1((i.macros?.carboG ?? 0) * f), gordura100: r1((i.macros?.gorduraG ?? 0) * f),
    fibra100: r1((i.macros?.fibraG ?? 0) * f),
    medidaNome: null, medidaGramas: null,
  };
}

const inputCls = 'rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-sm text-zinc-900';
const btnCls = 'rounded-xl bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
const btnSec = 'rounded-xl border border-zinc-300 px-3 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50';

export default function DietaEditor({ clienteId, planos }: {
  clienteId: string; planos: PlanoInicial[];
}) {
  const inicial = planos.find((p) => p.ativo) ?? planos[0] ?? null;
  const [planoId, setPlanoId] = useState<string | null>(inicial?.id ?? null);
  const [ativo, setAtivo] = useState<boolean>(inicial?.ativo ?? false);
  const [titulo, setTitulo] = useState(inicial?.titulo ?? 'Nova dieta');
  const [objetivo, setObjetivo] = useState(inicial?.objetivo ?? '');
  const [meta, setMeta] = useState({
    kcalMeta: inicial?.kcalMeta ?? '', proteinaMetaG: inicial?.proteinaMetaG ?? '',
    carboMetaG: inicial?.carboMetaG ?? '', gorduraMetaG: inicial?.gorduraMetaG ?? '',
    fibraMetaG: inicial?.fibraMetaG ?? '',
  });
  const [refeicoes, setRefeicoes] = useState<Refeicao[]>(
    inicial && inicial.refeicoes.length
      ? inicial.refeicoes.map((r) => ({
          nome: r.nome, horario: r.horario ?? '', itens: r.itens.map(itemDoPlano),
        }))
      : REFEICOES_PADRAO);
  const [status, setStatus] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [buscas, setBuscas] = useState<Record<number, string>>({});
  const [resultados, setResultados] = useState<Record<number, AlimentoBusca[]>>({});
  const sujo = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const total = useMemo(() => soma(refeicoes.flatMap((r) => r.itens)), [refeicoes]);

  const marcarSujo = () => { sujo.current = true; };

  async function api(acao: string, dados: Record<string, unknown>) {
    const res = await fetch(`/api/personal/clientes/${clienteId}/nutricao`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao, dados }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Erro ao salvar');
    return json.resultado;
  }

  async function salvar(manual = true) {
    if (salvando) return;
    setSalvando(true);
    try {
      const resultado = await api('salvar_dieta', {
        planoId, titulo, objetivo: objetivo || null,
        kcalMeta: meta.kcalMeta || null, proteinaMetaG: meta.proteinaMetaG || null,
        carboMetaG: meta.carboMetaG || null, gorduraMetaG: meta.gorduraMetaG || null,
        fibraMetaG: meta.fibraMetaG || null,
        refeicoes: refeicoes.map((r) => ({
          nome: r.nome, horario: r.horario || null,
          itens: r.itens.map((i) => ({
            alimentoId: i.alimentoId, gramas: i.gramas,
            medidaCaseira: i.medidaCaseira || null, substitutos: i.substitutos,
          })),
        })),
      });
      if (resultado?.planoId && resultado.planoId !== planoId) setPlanoId(resultado.planoId);
      sujo.current = false;
      setStatus(manual ? 'Dieta salva.' : 'Salvo automaticamente.');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Erro ao salvar');
    } finally { setSalvando(false); }
  }

  // Salvamento automático: 3s depois da última alteração (só com título).
  useEffect(() => {
    if (!sujo.current || !titulo.trim()) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void salvar(false); }, 3000);
    return () => { if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refeicoes, titulo, objetivo, meta]);

  async function buscar(idx: number, termo: string) {
    setBuscas((b) => ({ ...b, [idx]: termo }));
    if (termo.trim().length < 2) { setResultados((r) => ({ ...r, [idx]: [] })); return; }
    const res = await fetch(
      `/api/personal/clientes/${clienteId}/nutricao?busca=${encodeURIComponent(termo)}`);
    const json = await res.json().catch(() => ({}));
    setResultados((r) => ({ ...r, [idx]: json.alimentos ?? [] }));
  }

  function adicionarItem(idx: number, a: AlimentoBusca) {
    const gramas = a.medidaCaseiraGramas ?? 100;
    const item: Item = {
      alimentoId: a.id, nome: a.nome, gramas,
      medidaCaseira: a.medidaCaseira ?? '', substitutos: [],
      kcal100: a.kcal, proteina100: a.proteinaG, carbo100: a.carboG,
      gordura100: a.gorduraG, fibra100: a.fibraG,
      medidaNome: a.medidaCaseira, medidaGramas: a.medidaCaseiraGramas,
    };
    setRefeicoes((rs) => rs.map((r, i) => (i === idx ? { ...r, itens: [...r.itens, item] } : r)));
    setBuscas((b) => ({ ...b, [idx]: '' }));
    setResultados((r) => ({ ...r, [idx]: [] }));
    marcarSujo();
  }

  async function sugerirSubstitutos(refIdx: number, itemIdx: number) {
    const item = refeicoes[refIdx].itens[itemIdx];
    const res = await fetch(
      `/api/personal/clientes/${clienteId}/nutricao?equivalentes=${item.alimentoId}&gramas=${item.gramas}`);
    const json = await res.json().catch(() => ({}));
    const subs: Substituto[] = json.substitutos ?? [];
    setRefeicoes((rs) => rs.map((r, i) => (i !== refIdx ? r : {
      ...r,
      itens: r.itens.map((it, j) => (j === itemIdx ? { ...it, substitutos: subs } : it)),
    })));
    setStatus(subs.length ? 'Substitutos equivalentes adicionados ao item.' : 'Sem equivalentes para este item.');
    marcarSujo();
  }

  const mover = (idx: number, dir: -1 | 1) => {
    setRefeicoes((rs) => {
      const copia = [...rs];
      const alvo = idx + dir;
      if (alvo < 0 || alvo >= copia.length) return rs;
      [copia[idx], copia[alvo]] = [copia[alvo], copia[idx]];
      return copia;
    });
    marcarSujo();
  };

  async function acaoPlano(acao: string, dados: Record<string, unknown>, ok: string) {
    if (!planoId) { setStatus('Salve a dieta antes desta ação.'); return; }
    try {
      await api(acao, { planoId, ...dados });
      setStatus(ok);
      if (acao === 'ativar_dieta') setAtivo(dados.ativo !== false);
      if (acao === 'duplicar_dieta') setTimeout(() => location.reload(), 600);
    } catch (e) { setStatus(e instanceof Error ? e.message : 'Erro'); }
  }

  const barra = (rotulo: string, valor: number, metaValor: number | string, unidade: string) => {
    const m = Number(metaValor) || 0;
    const pct = m > 0 ? Math.round((valor / m) * 100) : null;
    return (
      <div key={rotulo} className="min-w-28 flex-1">
        <p className="text-xs font-semibold text-zinc-600">
          {rotulo}: {valor}{unidade}{m > 0 ? ` / ${m}${unidade} (${pct}%)` : ''}
        </p>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-zinc-200">
          <div className={`h-full ${pct !== null && pct > 110 ? 'bg-red-500' : 'bg-emerald-600'}`}
            style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-zinc-600">Título da dieta
          <input value={titulo} onChange={(e) => { setTitulo(e.target.value); marcarSujo(); }}
            className={`${inputCls} mt-1 block w-64`} />
        </label>
        <label className="text-xs font-semibold text-zinc-600">Objetivo
          <input value={objetivo} onChange={(e) => { setObjetivo(e.target.value); marcarSujo(); }}
            placeholder="Ex.: definição" className={`${inputCls} mt-1 block w-44`} />
        </label>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${ativo ? 'bg-emerald-100 text-emerald-800' : 'bg-zinc-100 text-zinc-600'}`}>
          {ativo ? 'Ativa no app do aluno' : 'Inativa no app'}
        </span>
      </div>

      <div className="flex flex-wrap gap-3">
        {([['kcalMeta', 'Meta kcal'], ['proteinaMetaG', 'Proteína (g)'],
          ['carboMetaG', 'Carbo (g)'], ['gorduraMetaG', 'Gordura (g)'],
          ['fibraMetaG', 'Fibra (g)']] as const).map(([campo, rotulo]) => (
          <label key={campo} className="text-xs font-semibold text-zinc-600">{rotulo}
            <input type="number" min="0" value={meta[campo]}
              onChange={(e) => { setMeta((m) => ({ ...m, [campo]: e.target.value })); marcarSujo(); }}
              className={`${inputCls} mt-1 block w-28`} />
          </label>
        ))}
      </div>

      <div className="flex flex-wrap gap-4 rounded-xl bg-zinc-50 p-4">
        {barra('Kcal', Math.round(total.kcal), meta.kcalMeta, '')}
        {barra('Proteína', total.proteinaG, meta.proteinaMetaG, 'g')}
        {barra('Carbo', total.carboG, meta.carboMetaG, 'g')}
        {barra('Gordura', total.gorduraG, meta.gorduraMetaG, 'g')}
        {barra('Fibra', total.fibraG, meta.fibraMetaG, 'g')}
      </div>

      {refeicoes.map((ref, refIdx) => {
        const macrosRef = soma(ref.itens);
        return (
          <section key={refIdx} className="rounded-xl border border-zinc-200 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <input value={ref.nome} aria-label="Nome da refeição"
                onChange={(e) => {
                  setRefeicoes((rs) => rs.map((r, i) => (i === refIdx ? { ...r, nome: e.target.value } : r)));
                  marcarSujo();
                }} className={`${inputCls} w-52 font-semibold`} />
              <input type="time" value={ref.horario} aria-label="Horário"
                onChange={(e) => {
                  setRefeicoes((rs) => rs.map((r, i) => (i === refIdx ? { ...r, horario: e.target.value } : r)));
                  marcarSujo();
                }} className={inputCls} />
              <span className="text-xs font-semibold text-zinc-500">
                {Math.round(macrosRef.kcal)} kcal · P {macrosRef.proteinaG}g · C {macrosRef.carboG}g ·
                G {macrosRef.gorduraG}g · Fibra {macrosRef.fibraG}g
              </span>
              <span className="ml-auto flex gap-1">
                <button type="button" className={btnSec} onClick={() => mover(refIdx, -1)} aria-label="Subir refeição">↑</button>
                <button type="button" className={btnSec} onClick={() => mover(refIdx, 1)} aria-label="Descer refeição">↓</button>
                <button type="button" className={btnSec}
                  onClick={() => { setRefeicoes((rs) => rs.filter((_, i) => i !== refIdx)); marcarSujo(); }}>
                  Excluir
                </button>
              </span>
            </div>

            <ul className="mt-3 space-y-2">
              {ref.itens.map((item, itemIdx) => {
                const m = macrosItem(item);
                const medidas = item.medidaGramas
                  ? Math.round((item.gramas / item.medidaGramas) * 10) / 10 : null;
                return (
                  <li key={itemIdx} className="rounded-lg bg-zinc-50 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-48 flex-1 text-sm font-semibold">{item.nome}</span>
                      <label className="text-xs font-semibold text-zinc-600">Gramas
                        <input type="number" min="1" max="2000" value={item.gramas}
                          onChange={(e) => {
                            const gramas = Math.max(1, Number(e.target.value) || 1);
                            setRefeicoes((rs) => rs.map((r, i) => (i !== refIdx ? r : {
                              ...r, itens: r.itens.map((it, j) => (j === itemIdx ? { ...it, gramas } : it)),
                            })));
                            marcarSujo();
                          }} className={`${inputCls} ml-1 w-24`} />
                      </label>
                      <input value={item.medidaCaseira} placeholder="Medida caseira"
                        aria-label="Medida caseira"
                        onChange={(e) => {
                          setRefeicoes((rs) => rs.map((r, i) => (i !== refIdx ? r : {
                            ...r,
                            itens: r.itens.map((it, j) => (j === itemIdx
                              ? { ...it, medidaCaseira: e.target.value } : it)),
                          })));
                          marcarSujo();
                        }} className={`${inputCls} w-44`} />
                      <span className="text-xs text-zinc-600">
                        {Math.round(m.kcal)} kcal · P {m.proteinaG}g · C {m.carboG}g · G {m.gorduraG}g · Fibra {m.fibraG}g
                        {medidas !== null && item.medidaNome ? ` · ≈ ${medidas}× ${item.medidaNome}` : ''}
                      </span>
                      <button type="button" className={btnSec}
                        onClick={() => void sugerirSubstitutos(refIdx, itemIdx)}>
                        Substitutos
                      </button>
                      <button type="button" className={btnSec}
                        onClick={() => {
                          setRefeicoes((rs) => rs.map((r, i) => (i !== refIdx ? r : {
                            ...r, itens: r.itens.filter((_, j) => j !== itemIdx),
                          })));
                          marcarSujo();
                        }}>Remover</button>
                    </div>
                    {item.substitutos.length > 0 && (
                      <p className="mt-2 text-xs text-zinc-600">
                        <strong>Ou troque por:</strong>{' '}
                        {item.substitutos.map((s) => `${s.nome} ${s.gramas}g (${Math.round(s.kcal)} kcal)`).join(' · ')}
                      </p>
                    )}
                  </li>
                );
              })}
              {ref.itens.length === 0 && (
                <li className="text-sm text-zinc-500">Nenhum alimento ainda — busque abaixo.</li>
              )}
            </ul>

            <div className="relative mt-3">
              <input value={buscas[refIdx] ?? ''} placeholder="Buscar alimento (ex.: frango, arroz, aveia)..."
                aria-label="Buscar alimento"
                onChange={(e) => void buscar(refIdx, e.target.value)}
                className={`${inputCls} w-full`} />
              {(resultados[refIdx]?.length ?? 0) > 0 && (
                <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-zinc-200 bg-white shadow-lg">
                  {resultados[refIdx].map((a) => (
                    <li key={a.id}>
                      <button type="button" onClick={() => adicionarItem(refIdx, a)}
                        className="flex w-full flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-zinc-50">
                        <span className="font-semibold">{a.nome}
                          <span className="ml-2 text-xs font-normal text-zinc-500">
                            {a.categoria ?? ''} · {a.fonte}
                          </span>
                        </span>
                        <span className="text-xs text-zinc-600">
                          {a.kcal} kcal/100g · P {a.proteinaG}g
                          {a.medidaCaseira ? ` · ${a.medidaCaseira} (${a.medidaCaseiraGramas}g)` : ''}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        );
      })}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnSec}
          onClick={() => {
            setRefeicoes((rs) => [...rs, { nome: 'Nova refeição', horario: '', itens: [] }]);
            marcarSujo();
          }}>+ Refeição</button>
        <button type="button" className={btnCls} disabled={salvando} onClick={() => void salvar(true)}>
          {salvando ? 'Salvando...' : 'Salvar dieta'}
        </button>
        <button type="button" className={btnSec}
          onClick={() => void acaoPlano('ativar_dieta', { ativo: !ativo },
            ativo ? 'Dieta inativada no app do aluno.' : 'Dieta ativa no app do aluno (única ativa).')}>
          {ativo ? 'Inativar no app' : 'Ativar no app do aluno'}
        </button>
        <button type="button" className={btnSec}
          onClick={() => void acaoPlano('duplicar_dieta', {}, 'Dieta duplicada (cópia inativa).')}>
          Duplicar
        </button>
        <button type="button" className={btnSec}
          onClick={() => void acaoPlano('salvar_modelo', { favorito: false }, 'Salva como modelo na biblioteca.')}>
          Salvar como modelo
        </button>
        <button type="button" className={btnSec}
          onClick={() => void acaoPlano('favorito', { tipo: 'DIETA', referenciaId: planoId }, 'Favorito atualizado.')}>
          ★ Favoritar
        </button>
        {planoId && (
          <a className={btnSec} target="_blank" rel="noopener"
            href={`/app/dieta-imprimir?clienteId=${clienteId}&planoId=${planoId}`}>
            PDF / Imprimir
          </a>
        )}
      </div>
      {status && <p className="text-sm font-semibold text-zinc-700" role="status">{status}</p>}
      <p className="text-xs text-zinc-500">
        Salvamento automático 3 segundos após alterar. Macros calculados por gramas
        sobre a base brasileira (referência TACO) + alimentos próprios da academia.
      </p>
    </div>
  );
}
