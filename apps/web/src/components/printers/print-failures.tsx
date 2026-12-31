'use client';

import { useSyncExternalStore } from 'react';
import { Printer, X } from 'lucide-react';
import { ROLE_LABEL, dismissJob, failedJobs, onPrintersChange, retryJob, type Job } from '@/lib/printers';

const NONE: Job[] = [];

/** Papel que não saiu fica na tela até alguém resolver: a cozinha não sabe do que não recebeu. */
export function PrintFailures() {
  const jobs = useSyncExternalStore(onPrintersChange, failedJobs, () => NONE);
  if (!jobs.length) return null;
  return (
    <div role="alert" className="rounded-xl bg-white p-3 text-sm text-zinc-900 shadow-2xl ring-2 ring-red-500">
      <p className="flex items-center gap-2 font-semibold">
        <Printer aria-hidden strokeWidth={2} className="h-5 w-5 shrink-0 text-red-600" />
        {jobs.length === 1 ? 'Um papel não saiu' : `${jobs.length} papéis não saíram`}
      </p>
      <ul className="mt-2 flex max-h-72 flex-col gap-3 overflow-y-auto">
        {jobs.map((j) => (
          <li key={j.id}>
            <p className="font-medium">{j.role === 'cashier' ? `${j.title} · ${ROLE_LABEL.cashier}` : j.title}</p>
            <p className="text-zinc-700">{j.error}</p>
            <div className="mt-1.5 flex gap-2">
              <button onClick={() => void retryJob(j.id)} className="rounded-lg bg-zinc-900 px-3 py-1.5 font-medium text-white hover:bg-zinc-700">
                Imprimir de novo
              </button>
              <button onClick={() => dismissJob(j.id)} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-zinc-700 hover:bg-zinc-100">
                <X aria-hidden className="h-4 w-4" /> Já resolvi
              </button>
            </div>
          </li>
        ))}
      </ul>
      {jobs.length > 1 && (
        <button onClick={() => jobs.forEach((j) => void retryJob(j.id))} className="mt-3 w-full rounded-lg px-3 py-1.5 font-medium ring-1 ring-zinc-300 hover:bg-zinc-50">
          Imprimir todos de novo
        </button>
      )}
    </div>
  );
}
