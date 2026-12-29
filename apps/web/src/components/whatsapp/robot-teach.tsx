'use client';

import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, Button, Field, Input, Textarea } from '@/components/ui';
import { api } from '@/lib/api';

type Answers = Record<string, { v: string; d?: string }>;
interface Form {
  robotName: string;
  answers: Answers;
  knowledge: string;
  style: string;
}
interface Question {
  key: string;
  about: 'store' | 'style';
  label: string;
  options: { value: string; label: string; detail: string | null; placeholder: string | null }[];
}
interface Teaching extends Form {
  /** lido do cadastro na hora: cardápio, horários, bairros… */
  knows: { label: string; text: string }[];
  missing: string[];
  questions: Question[];
}

const formOf = ({ robotName, answers, knowledge, style }: Teaching): Form => ({ robotName, answers, knowledge, style });
/** a ordem das respostas não conta como mudança */
const key = (f: Form) => JSON.stringify([f.robotName, f.knowledge, f.style, Object.entries(f.answers).sort(([a], [b]) => a.localeCompare(b))]);
/** trechos de modelo que ninguém preencheu: "[quais]" */
const blanks = (text: string) => text.match(/\[[^\]\n]+\]/g) ?? [];

/** O atendente já vem montado com o cadastro da loja; aqui a loja só toca nas respostas que faltam. */
export function RobotTeach({ storeId, onClose }: { storeId: string; onClose: () => void }) {
  const url = `/stores/${storeId}/whatsapp/teaching`;
  const [info, setInfo] = useState<Teaching | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Teaching>(url).then(
      (t) => {
        setInfo(t);
        setForm(formOf(t));
      },
      (e) => setError(e.message),
    );
  }, [url]);

  const back = (
    <button type="button" onClick={onClose} className="self-start text-sm font-medium text-zinc-600 underline">
      Voltar aos pedidos
    </button>
  );
  if (!form || !info)
    return (
      <div className="flex flex-col gap-3">
        {back}
        {error ? <Alert>{error}</Alert> : <p className="text-zinc-500">Carregando…</p>}
      </div>
    );

  const dirty = key(form) !== key(formOf(info));
  const change = (part: Partial<Form>) => setForm({ ...form, ...part });
  const ask = (about: Question['about']) =>
    info.questions
      .filter((q) => q.about === about)
      .map((q) => <Ask key={q.key} question={q} answer={form.answers[q.key]} onChange={(a) => change({ answers: { ...form.answers, [q.key]: a } })} />);
  const open = info.questions.filter((q) => !form.answers[q.key]).length;
  const unfilled = [...blanks(form.knowledge), ...blanks(form.style)];

  return (
    <div className="flex flex-col gap-4">
      {back}
      <div>
        <h1 className="text-lg font-semibold">Seu atendente virtual</h1>
        <p className="text-sm text-zinc-600">Ele já está montado com os dados da sua loja. Confira e responda o que falta.</p>
      </div>

      <section className="rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
        <h2 className="font-semibold">O que ele já sabe</h2>
        <p className="text-sm text-zinc-600">Mudou na Oxe, ele fica sabendo na hora.</p>
        <ul className="mt-3 flex flex-col gap-2 text-sm">
          {info.knows.map((k) => (
            <li key={k.label} className="flex gap-2">
              <CircleCheck aria-hidden strokeWidth={1.75} className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span className="min-w-0 break-words">
                <strong className="font-medium">{k.label}:</strong> {k.text}
              </span>
            </li>
          ))}
          {info.missing.map((m) => (
            <li key={m} className="flex gap-2 text-amber-900">
              <TriangleAlert aria-hidden strokeWidth={1.75} className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span className="min-w-0">{m}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-2xl bg-white p-4 text-sm ring-1 ring-zinc-200">
        <h2 className="text-base font-semibold">O que ele faz</h2>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-zinc-700">
          <li>Cumprimenta, tira dúvidas e sugere pratos.</li>
          <li>Monta o pedido, mostra o total e só lança depois do &quot;sim&quot; do cliente.</li>
          <li>Com a loja fechada, diz quando abre.</li>
        </ul>
        <h3 className="mt-3 font-medium">Quando ele chama a equipe</h3>
        <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-zinc-700">
          <li>Reclamação, cancelamento, troca ou devolução de dinheiro.</li>
          <li>Chave Pix, alergia ou algo que ele não sabe.</li>
          <li>Cliente que pede para falar com uma pessoa.</li>
        </ul>
      </section>

      <form
        className="flex flex-col gap-5 rounded-2xl bg-white p-4 ring-1 ring-zinc-200"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            const t = await api<Teaching>(url, { method: 'PUT', json: form, notify: 'Atendente salvo', ownError: true });
            setInfo(t);
            setForm(formOf(t));
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Não consegui salvar.');
          }
          setBusy(false);
        }}
      >
        <div>
          <h2 className="font-semibold">Responda sobre a loja</h2>
          <p className="text-sm text-zinc-600">
            {open ? `${open === 1 ? 'Falta 1 resposta' : `Faltam ${open} respostas`}. Se o cliente perguntar algo sem resposta, ele chama a equipe.` : 'Tudo respondido.'}
          </p>
        </div>
        {ask('store')}
        <h2 className="border-t border-zinc-200 pt-4 font-semibold">Jeito de atender</h2>
        <Field label="Nome do atendente (opcional)" hint="Ele sempre avisa que é um atendente virtual.">
          <Input value={form.robotName} maxLength={40} placeholder="Ex.: Bia" onChange={(e) => change({ robotName: e.target.value })} />
        </Field>
        {ask('style')}
        {unfilled.length > 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            No seu texto ainda há trechos entre colchetes. Troque pela resposta ou apague: {[...new Set(unfilled)].slice(0, 6).join(' ')}
          </p>
        )}
        <details className="border-t border-zinc-200 pt-4" open={info.knowledge || info.style ? true : undefined}>
          <summary className="cursor-pointer font-semibold">Quer contar mais alguma coisa? (opcional)</summary>
          <div className="mt-3 flex flex-col gap-4">
            <Field label="Sobre a loja" hint="Escreva do seu jeito, como se explicasse para um funcionário novo.">
              <Textarea
                rows={form.knowledge ? 10 : 4}
                maxLength={6000}
                value={form.knowledge}
                placeholder="Ex.: A marmita grande serve 2 pessoas. Às terças tem música ao vivo."
                onChange={(e) => change({ knowledge: e.target.value })}
              />
            </Field>
            <Field label="Sobre o atendimento" hint="Preço, taxa e regras de segurança ele segue sempre pela Oxe.">
              <Textarea rows={form.style ? 6 : 3} maxLength={1500} value={form.style} placeholder="Ex.: Chame o cliente pelo nome." onChange={(e) => change({ style: e.target.value })} />
            </Field>
          </div>
        </details>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" disabled={busy || !dirty}>
          {busy ? 'Salvando…' : dirty ? 'Salvar' : 'Salvo'}
        </Button>
      </form>
      <RobotTry storeId={storeId} dirty={dirty} />
    </div>
  );
}

/** Uma pergunta de toque; algumas respostas abrem um campo curto. */
function Ask({ question: q, answer, onChange }: { question: Question; answer: Answers[string] | undefined; onChange: (a: Answers[string]) => void }) {
  const chosen = q.options.find((o) => o.value === answer?.v);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium text-zinc-800">{q.label}</legend>
      <div className="flex flex-wrap gap-2">
        {q.options.map((o) => (
          <label
            key={o.value}
            className={`cursor-pointer rounded-full px-4 py-2 text-sm ring-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 ${
              o === chosen ? 'bg-selected font-medium text-selected-contrast ring-selected' : 'bg-white text-zinc-700 ring-zinc-300 hover:bg-zinc-50'
            }`}
          >
            <input type="radio" name={`robo-${q.key}`} className="sr-only" checked={o === chosen} onChange={() => onChange({ v: o.value })} />
            {o.label}
          </label>
        ))}
      </div>
      {chosen?.detail && (
        <Input aria-label={`${q.label} ${chosen.detail}`} value={answer?.d ?? ''} maxLength={120} placeholder={`${chosen.detail} ${chosen.placeholder ?? ''}`} onChange={(e) => onChange({ v: chosen.value, d: e.target.value || undefined })} />
      )}
    </fieldset>
  );
}

interface Line {
  own: boolean;
  text: string;
  needsPerson?: boolean;
}

/** Conversa de mentira: nada vai para o WhatsApp. */
function RobotTry({ storeId, dirty }: { storeId: string; dirty: boolean }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  return (
    <form
      className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-zinc-200"
      onSubmit={async (e) => {
        e.preventDefault();
        const ask = text.trim();
        if (!ask || busy) return;
        const next = [...lines, { own: false, text: ask }];
        setLines(next);
        setText('');
        setError('');
        setBusy(true);
        try {
          const messages = next.slice(-20).map(({ own, text: t }) => ({ own, text: t.slice(0, 1500) }));
          const r = await api<{ reply: string; needsPerson: boolean }>(`/stores/${storeId}/whatsapp/suggest`, { method: 'POST', json: { mode: 'trial', messages }, notify: false, ownError: true });
          if (r.reply) setLines([...next, { own: true, text: r.reply, needsPerson: r.needsPerson }]);
          else setError('Aqui o robô preferiu não responder nada.');
        } catch (err) {
          setLines(lines);
          setText(ask);
          setError(err instanceof Error ? err.message : 'A I.A. não respondeu.');
        }
        setBusy(false);
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Experimentar</h2>
          <p className="text-sm text-zinc-600">Escreva como se fosse o cliente. Nada vai para o WhatsApp.</p>
        </div>
        {lines.length > 0 && (
          <button type="button" disabled={busy} onClick={() => setLines([])} className="shrink-0 text-sm font-medium text-zinc-600 underline">
            Recomeçar
          </button>
        )}
      </div>
      {dirty && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Salve as mudanças para o robô usá-las aqui.</p>}
      {lines.length > 0 && (
        <ul className="flex flex-col gap-2" aria-live="polite">
          {lines.map((l, i) => (
            <li key={i} className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm ${l.own ? 'self-end bg-emerald-100' : 'self-start bg-zinc-100'}`}>
              {l.text}
              {l.needsPerson && <span className="mt-1 block text-xs font-medium text-orange-800">Aqui ele chama a equipe.</span>}
            </li>
          ))}
        </ul>
      )}
      {error && <Alert kind="info">{error}</Alert>}
      <div className="flex gap-2">
        <Input className="min-w-0 flex-1" aria-label="Mensagem do cliente" placeholder="Ex.: vocês entregam no Centro?" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" disabled={busy || !text.trim()}>
          {busy ? '…' : 'Perguntar'}
        </Button>
      </div>
    </form>
  );
}
