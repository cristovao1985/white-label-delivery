'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' }) {
  return (
    <button
      {...props}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50',
        variant === 'primary' && 'bg-brand text-brand-contrast hover:brightness-95',
        variant === 'ghost' && 'border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50',
        variant === 'danger' && 'text-red-600 hover:bg-red-50',
        className,
      )}
    />
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('flex flex-col gap-1 text-sm', className)}>
      <span className="font-medium text-zinc-700">{label}</span>
      {children}
      {hint && <span className="text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

const inputClass =
  'rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputClass, className)} />;
}

/** Campo de senha com o "olho" para mostrar/esconder o que foi digitado. */
export function PasswordInput({ className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <span className="relative flex">
      <input {...props} type={visible ? 'text' : 'password'} className={cx(inputClass, 'w-full pr-10', className)} autoCapitalize="none" spellCheck={false} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Esconder senha' : 'Mostrar senha'}
        aria-pressed={visible}
        title={visible ? 'Esconder senha' : 'Mostrar senha'}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-zinc-500 hover:text-zinc-800 focus-visible:outline-2 focus-visible:outline-brand"
      >
        <Icon aria-hidden className="h-4 w-4" strokeWidth={1.75} />
      </button>
    </span>
  );
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputClass, className)} />;
}

export function Checkbox({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-zinc-700">
      <input type="checkbox" {...props} className="h-4 w-4 accent-[var(--brand-primary)]" />
      {label}
    </label>
  );
}

export function Card({ title, actions, children, className }: { title?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl border border-zinc-200 bg-white p-5 shadow-sm', className)}>
      {(title || actions) && (
        <header className="mb-4 flex items-center justify-between gap-4">
          {title && <h2 className="text-base font-semibold text-zinc-900">{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

/** Painel ao lado do conteúdo (tela larga): mesma estrutura da janela, sem cobrir o que está atrás. */
export function SidePanel({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Esc de um campo ou de uma janela aberta por cima não fecha o painel
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select') || document.querySelector('[aria-modal="true"]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    // título e botões sempre à vista; só o meio rola, e só quando o pedido é grande
    <aside aria-label={title} className="flex h-full w-[340px] shrink-0 flex-col overflow-hidden rounded-2xl 2xl:w-[400px] bg-white ring-1 ring-zinc-200">
      <header className="flex shrink-0 items-center justify-between border-b border-zinc-100 px-4 py-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button onClick={onClose} aria-label="Fechar" className="rounded-lg px-2 text-2xl leading-none text-zinc-400 hover:text-zinc-700">
          ×
        </button>
      </header>
      <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-3 [scrollbar-width:thin]">{children}</div>
      {footer && <footer className="flex shrink-0 flex-wrap justify-end gap-1.5 border-t border-zinc-100 px-3 py-2 [&_button]:px-3 [&_button]:py-1.5">{footer}</footer>}
    </aside>
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
  huge,
  closable = true,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** janela bem grande (ex.: entregadores e mapa por cima do quadro de pedidos) */
  huge?: boolean;
  /** false: sem botão de fechar (nem Esc ou clique fora), ex.: troca de senha obrigatória */
  closable?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => closable && e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, closable]);

  // celular: tela cheia; computador: janela centralizada
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 sm:p-10"
      onMouseDown={(e) => closable && e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx('flex min-h-full w-full flex-col bg-white shadow-xl sm:min-h-0 sm:rounded-2xl', huge ? 'sm:max-w-6xl' : wide ? 'sm:max-w-4xl' : 'sm:max-w-2xl')}
      >
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-100 bg-white px-4 py-3 sm:rounded-t-2xl sm:px-6 sm:py-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          {closable && (
            <button onClick={onClose} aria-label="Fechar" className="rounded-lg px-2 text-2xl leading-none text-zinc-400 hover:text-zinc-700">
              ×
            </button>
          )}
        </header>
        <div className="flex-1 px-4 py-4 sm:px-6 sm:py-5">{children}</div>
        {footer && (
          <footer className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-zinc-100 bg-white px-4 py-3 sm:rounded-b-2xl sm:px-6 sm:py-4">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

export function Badge({ tone = 'zinc', children }: { tone?: 'zinc' | 'amber' | 'emerald' | 'red' | 'brand'; children: ReactNode }) {
  const tones = {
    zinc: 'bg-zinc-100 text-zinc-600',
    amber: 'bg-amber-100 text-amber-800',
    emerald: 'bg-emerald-100 text-emerald-800',
    red: 'bg-red-100 text-red-700',
    brand: 'bg-brand/15 text-zinc-800',
  };
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', tones[tone])}>{children}</span>;
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={() => onChange(!checked)}
      className={cx('relative h-5 w-9 shrink-0 rounded-full transition', checked ? 'bg-brand' : 'bg-zinc-300')}
    >
      <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(inputClass, 'min-h-20', className)} />;
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info'; children: ReactNode }) {
  if (!children) return null;
  return (
    <p
      className={cx(
        'whitespace-pre-line rounded-lg px-3 py-2 text-sm',
        kind === 'error' ? 'bg-red-50 text-red-700' : kind === 'info' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-700',
      )}
    >
      {children}
    </p>
  );
}
