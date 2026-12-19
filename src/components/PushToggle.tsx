import { useEffect, useState } from 'react';

// Botão "Ativar notificações" (Web Push do PWA). Estados: carregando,
// sem suporte, permissão negada, desativado, ativado. No iPhone o push
// só funciona com o app instalado na tela de início (iOS 16.4+).
type Estado = 'carregando' | 'sem-suporte' | 'negado' | 'desativado' | 'ativado' | 'erro';

function chaveParaBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export default function PushToggle() {
  const [estado, setEstado] = useState<Estado>('carregando');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    (async () => {
      try {
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
          setEstado('sem-suporte');
          return;
        }
        if (Notification.permission === 'denied') {
          setEstado('negado');
          return;
        }
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        setEstado(sub ? 'ativado' : 'desativado');
      } catch {
        setEstado('erro');
      }
    })();
  }, []);

  async function ativar() {
    setOcupado(true);
    setAviso('');
    try {
      const permissao = await Notification.requestPermission();
      if (permissao !== 'granted') {
        setEstado(permissao === 'denied' ? 'negado' : 'desativado');
        return;
      }
      const resp = await fetch('/api/push');
      const dados = await resp.json().catch(() => null);
      if (!resp.ok || !dados?.publicKey) throw new Error('sem chave');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: chaveParaBytes(dados.publicKey),
      });
      const salvo = await fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      if (!salvo.ok) throw new Error('não salvou');
      setEstado('ativado');
      await fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao: 'teste' }),
      }).catch(() => null);
      setAviso('Pronto! Mandamos um aviso de teste.');
    } catch {
      setEstado('erro');
      setAviso('Não deu para ativar agora. Tente de novo.');
    } finally {
      setOcupado(false);
    }
  }

  async function desativar() {
    setOcupado(true);
    setAviso('');
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/push', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => null);
        await sub.unsubscribe();
      }
      setEstado('desativado');
    } catch {
      setEstado('erro');
    } finally {
      setOcupado(false);
    }
  }

  if (estado === 'carregando') return null;

  const base =
    'inline-flex h-11 items-center justify-center rounded-full border px-3 sm:px-4 text-sm font-semibold transition disabled:opacity-60';
  return (
    <span className="inline-flex items-center gap-2">
      {estado === 'ativado' ? (
        <button type="button" onClick={desativar} disabled={ocupado}
          className={`${base} border-red-200 bg-red-50 text-red-700 hover:bg-red-100`}
          title="Notificações ativadas neste aparelho. Toque para desativar.">
          <span aria-hidden="true">🔔</span>
          <span className="hidden sm:inline">&nbsp;Avisos ligados</span>
        </button>
      ) : estado === 'negado' ? (
        <span className={`${base} border-zinc-200 bg-zinc-50 text-zinc-500`}
          title="Permissão negada no navegador. Libere nas configurações do site para receber avisos.">
          <span aria-hidden="true">🔕</span>
          <span className="hidden sm:inline">&nbsp;Avisos bloqueados</span>
        </span>
      ) : estado === 'sem-suporte' ? (
        <span className={`${base} border-zinc-200 bg-zinc-50 text-zinc-500`}
          title="Este navegador não suporta avisos. No iPhone, instale o app na tela de início primeiro.">
          <span aria-hidden="true">🔕</span>
          <span className="hidden sm:inline">&nbsp;Instale o app p/ avisos</span>
        </span>
      ) : (
        <button type="button" onClick={ativar} disabled={ocupado}
          className={`${base} border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900`}
          title="Receber avisos de mensagem, agenda e feed neste aparelho">
          <span aria-hidden="true">🔔</span>
          <span className="hidden sm:inline">&nbsp;Ativar avisos</span>
        </button>
      )}
      {aviso && <span className="sr-only" role="status">{aviso}</span>}
    </span>
  );
}
