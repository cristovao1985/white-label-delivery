'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, Motorbike, Check, LogOut as Leave, MapPin, X } from 'lucide-react';
import { Alert, Button } from '@/components/ui';
import { formatBRL } from '@/lib/api';
import { courierAppApi, type CourierStore, type CourierWork, type WorkCall } from '@/lib/courier-app';
import { courierPushState, enableCourierPush, type PushState } from '@/lib/push';

const POLL_MS = 5_000;

/** Posição atual (uma vez), para conferir a chegada na loja. */
function currentPosition(): Promise<{ lat: number; lng: number; accuracyM: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Este celular não informa a localização. Peça para a loja marcar sua chegada.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy }),
      (e) =>
        reject(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? 'Permita a localização para o app (no cadeado ao lado do endereço ou nas configurações do celular) e toque de novo.'
              : 'Não deu para pegar sua localização agora. Tente de novo ou peça para a loja marcar sua chegada.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 15_000 },
    );
  });
}

/** Bip curto de chamada (sem arquivo de som). */
function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.35].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.25, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.3);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {
    // sem som: fica a vibração e a tela
  }
  navigator.vibrate?.([300, 150, 300]);
}

/**
 * Trabalho de hoje: "Cheguei na loja" (entra na fila), posição na fila e a chamada da loja
 * (aceitar ou recusar em 1 minuto). Confere a cada 5 s enquanto o app está aberto.
 */
export function WorkPanel({ stores }: { stores: CourierStore[] }) {
  const active = stores.filter((s) => s.status === 'active');
  const [work, setWork] = useState<CourierWork[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [info, setInfo] = useState('');
  const rang = useRef(new Set<string>());

  const load = useCallback(
    () =>
      courierAppApi<CourierWork[]>('/work').then(
        (list) => {
          // fim da chamada no relógio deste celular (o dele pode estar adiantado ou atrasado)
          const at = Date.now();
          const w = list.map((s) => (s.call ? { ...s, call: { ...s.call, expiresAt: new Date(at + s.call.secondsLeft * 1000).toISOString() } } : s));
          setWork(w);
          // chamada nova: toca
          for (const s of w) if (s.call?.status === 'ringing' && !rang.current.has(s.call.id)) (rang.current.add(s.call.id), beep());
        },
        () => undefined,
      ),
    [],
  );

  useEffect(() => {
    if (!active.length) return;
    queueMicrotask(load);
    const t = setInterval(() => document.visibilityState === 'visible' && load(), POLL_MS);
    const onShow = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [active.length, load]);

  async function run(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    setError('');
    setInfo('');
    try {
      await fn();
      if (done) setInfo(done);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  if (!active.length) return null;
  const ringing = work?.find((w) => w.call?.status === 'ringing');

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-zinc-500">Trabalho agora</h2>
      <PushToggle />
      <Alert kind="success">{info}</Alert>
      <Alert>{error}</Alert>
      {active.map((s) => {
        const w = work?.find((x) => x.tenantId === s.tenantId);
        return (
          <div key={s.tenantId} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{s.name}</span>
              <Situation w={w} />
            </div>
            {w?.call?.status === 'accepted' && (
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                <strong>Você aceitou.</strong> Vá até o balcão de {w.call.storeName} buscar {w.call.orders ? `${w.call.orders} pedido(s)` : 'o pedido'}.
              </p>
            )}
            {w && !w.onRoute && w.queue && w.call?.status !== 'accepted' && (
              <p className="text-sm text-zinc-600">
                Você é o <strong className="text-zinc-900">{w.queue.position}º da fila</strong>
                {w.stores.length > 1 ? ` em ${w.queue.storeName}` : ''}. Aguarde a loja chamar.
              </p>
            )}
            {w && !w.onRoute && !w.queue && (
              <Button
                className="justify-center py-3 text-base"
                disabled={!!busy}
                onClick={() =>
                  run(
                    `arrive-${s.tenantId}`,
                    async () => {
                      const at = await currentPosition();
                      const r = await courierAppApi<{ storeName: string }>(`/stores/${s.tenantId}/arrive`, { method: 'POST', json: at });
                      setInfo(`Você entrou na fila de ${r.storeName}.`);
                    },
                  )
                }
              >
                <MapPin aria-hidden className="h-5 w-5" />
                {busy === `arrive-${s.tenantId}` ? 'Conferindo sua localização…' : 'Cheguei na loja'}
              </Button>
            )}
            {w?.queue && !w.onRoute && (
              <button
                className="flex items-center justify-center gap-1 text-sm text-zinc-500 underline"
                disabled={!!busy}
                onClick={() => run(`leave-${s.tenantId}`, () => courierAppApi(`/stores/${s.tenantId}/leave`, { method: 'POST' }), 'Você saiu da fila.')}
              >
                <Leave aria-hidden className="h-4 w-4" />
                Sair da fila
              </button>
            )}
          </div>
        );
      })}
      {ringing?.call && (
        <CallScreen
          key={ringing.call.id}
          call={ringing.call}
          busy={!!busy}
          onAnswer={(accept) =>
            run(
              'answer',
              () => courierAppApi(`/stores/${ringing.tenantId}/calls/${ringing.call!.id}/answer`, { method: 'POST', json: { accept } }),
              accept ? `Aceito. Vá até o balcão de ${ringing.call!.storeName}.` : 'Chamada recusada. Você continua no seu lugar na fila.',
            )
          }
          onTimeUp={load}
        />
      )}
    </section>
  );
}

function Situation({ w }: { w?: CourierWork }) {
  const [text, tone] = !w
    ? ['…', 'bg-zinc-100 text-zinc-500']
    : w.onRoute
      ? ['Em rota', 'bg-amber-100 text-amber-900']
      : w.queue
        ? ['Na loja', 'bg-emerald-100 text-emerald-900']
        : ['Fora da loja', 'bg-zinc-100 text-zinc-600'];
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{text}</span>;
}

/** Tela cheia da chamada, com contagem do minuto. */
function CallScreen({ call, busy, onAnswer, onTimeUp }: { call: WorkCall; busy: boolean; onAnswer: (accept: boolean) => void; onTimeUp: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((+new Date(call.expiresAt) - now) / 1000));
  useEffect(() => {
    if (left === 0) onTimeUp();
  }, [left, onTimeUp]);

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="chamada-titulo" className="fixed inset-0 z-50 flex flex-col justify-between bg-zinc-900 p-6 text-white">
      <div className="mt-8 flex flex-col items-center gap-4 text-center">
        <span className="flex h-20 w-20 animate-pulse items-center justify-center rounded-full bg-white/10">
          <Motorbike aria-hidden className="h-10 w-10" />
        </span>
        <h2 id="chamada-titulo" className="text-2xl font-bold">
          {call.storeName} está te chamando
        </h2>
        <div className="flex flex-col gap-1 text-lg text-white/80">
          <span>{call.orders ? `${call.orders} ${call.orders === 1 ? 'pedido' : 'pedidos'} para entregar` : 'Pedido pronto para buscar'}</span>
          {!!call.neighborhoods.length && <span>{call.neighborhoods.join(', ')}</span>}
          {call.feeCents != null && call.feeCents > 0 && <span className="font-semibold text-white">Você ganha {formatBRL(call.feeCents)}</span>}
        </div>
        <span className={`text-5xl font-black tabular-nums ${left <= 10 ? 'text-amber-300' : ''}`}>{left}s</span>
        <p className="text-sm text-white/60">Sem resposta, a chamada passa para o próximo e você vai para o fim da fila.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 pb-4">
        <button
          disabled={busy || left === 0}
          onClick={() => onAnswer(false)}
          className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 py-5 text-lg font-semibold ring-1 ring-white/30 disabled:opacity-50"
        >
          <X aria-hidden className="h-6 w-6" />
          Recusar
        </button>
        <button
          disabled={busy || left === 0}
          onClick={() => onAnswer(true)}
          className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-5 text-lg font-bold text-white disabled:opacity-50"
        >
          <Check aria-hidden className="h-6 w-6" />
          Aceitar
        </button>
      </div>
    </div>
  );
}

const PUSH_TEXT: Record<PushState, string> = {
  on: 'Chamadas ligadas neste celular',
  off: 'Ligue para receber as chamadas mesmo com o app fechado',
  denied: 'Os avisos estão bloqueados. Libere as notificações do app nas configurações do celular.',
  'ios-install': 'No iPhone, as chamadas só chegam com o app na Tela de Início (Compartilhar → Adicionar à Tela de Início).',
  unsupported: 'Este navegador não recebe avisos. Deixe o app aberto para ver as chamadas.',
};

function PushToggle() {
  const [state, setState] = useState<PushState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => queueMicrotask(() => setState(courierPushState())), []);
  if (!state) return null;

  async function enable() {
    setBusy(true);
    setError('');
    try {
      setState(await enableCourierPush((sub) => courierAppApi('/push', { method: 'POST', json: sub })));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`flex items-center gap-3 rounded-2xl p-3 text-sm ring-1 ${state === 'on' ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-amber-50 text-amber-950 ring-amber-200'}`}>
      {state === 'on' ? <Bell aria-hidden className="h-5 w-5 shrink-0" /> : <BellOff aria-hidden className="h-5 w-5 shrink-0" />}
      <span className="flex-1">
        {PUSH_TEXT[state]}
        {error && <span className="mt-1 block text-red-700">{error}</span>}
      </span>
      {state === 'off' && (
        <Button onClick={enable} disabled={busy} className="shrink-0">
          {busy ? 'Ligando…' : 'Ligar'}
        </Button>
      )}
    </div>
  );
}
