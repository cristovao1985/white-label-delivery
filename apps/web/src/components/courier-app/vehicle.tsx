'use client';

import { useState } from 'react';
import { Bike, Car, Footprints, Motorbike, Pencil } from 'lucide-react';
import { Alert, Button, Field, Input } from '@/components/ui';
import {
  VEHICLE_LABEL,
  cleanPlate,
  courierAppApi,
  hasPlate,
  validPlate,
  vehicleText,
  type CourierVehicle,
  type VehicleType,
} from '@/lib/courier-app';

export interface VehicleForm {
  vehicle: VehicleType | '';
  vehiclePlate: string;
  vehicleModel: string;
  vehicleColor: string;
}

export const emptyVehicle: VehicleForm = { vehicle: '', vehiclePlate: '', vehicleModel: '', vehicleColor: '' };

export const vehicleForm = (v: CourierVehicle | null): VehicleForm =>
  v ? { vehicle: v.type, vehiclePlate: v.plate ?? '', vehicleModel: v.model ?? '', vehicleColor: v.color ?? '' } : emptyVehicle;

/** O que falta para o veículo valer (null = pronto). */
export function vehicleProblem(f: VehicleForm) {
  if (!f.vehicle) return 'Escolha o seu veículo';
  if (hasPlate(f.vehicle) && !validPlate(f.vehiclePlate)) return 'Confira a placa (ex.: ABC1D23 ou ABC1234)';
  return null;
}

/** Corpo que a API recebe. */
export const vehiclePayload = (f: VehicleForm) => ({
  vehicle: f.vehicle,
  vehiclePlate: hasPlate(f.vehicle) ? f.vehiclePlate : null,
  vehicleModel: f.vehicle === 'on_foot' ? null : f.vehicleModel.trim() || null,
  vehicleColor: f.vehicle === 'on_foot' ? null : f.vehicleColor.trim() || null,
});

const ICON: Record<VehicleType, typeof Bike> = { motorcycle: Motorbike, car: Car, bicycle: Bike, on_foot: Footprints };
const ORDER: VehicleType[] = ['motorcycle', 'car', 'bicycle', 'on_foot'];

/** Tipo (botões), placa, modelo e cor. */
export function VehicleFields({ value: f, onChange }: { value: VehicleForm; onChange: (f: VehicleForm) => void }) {
  const set = <K extends keyof VehicleForm>(k: K, v: VehicleForm[K]) => onChange({ ...f, [k]: v });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-medium text-zinc-700">Seu veículo</legend>
      <div className="grid grid-cols-4 gap-2">
        {ORDER.map((t) => {
          const Icon = ICON[t];
          const on = f.vehicle === t;
          return (
            <button
              key={t}
              type="button"
              onClick={() => set('vehicle', t)}
              aria-pressed={on}
              className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs font-medium ring-1 ${on ? 'bg-zinc-900 text-white ring-zinc-900' : 'bg-white text-zinc-700 ring-zinc-300'}`}
            >
              <Icon aria-hidden className="h-5 w-5" />
              {VEHICLE_LABEL[t]}
            </button>
          );
        })}
      </div>
      {hasPlate(f.vehicle) && (
        <Field label="Placa" hint="Antiga (ABC1234) ou Mercosul (ABC1D23).">
          <Input
            value={f.vehiclePlate}
            onChange={(e) => set('vehiclePlate', cleanPlate(e.target.value))}
            className="font-mono text-lg uppercase tracking-[0.2em]"
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="ABC1D23"
            required
          />
        </Field>
      )}
      {f.vehicle && f.vehicle !== 'on_foot' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Modelo (opcional)">
            <Input value={f.vehicleModel} onChange={(e) => set('vehicleModel', e.target.value)} maxLength={40} placeholder={f.vehicle === 'car' ? 'Gol' : f.vehicle === 'bicycle' ? 'Caloi' : 'CG 160'} />
          </Field>
          <Field label="Cor (opcional)">
            <Input value={f.vehicleColor} onChange={(e) => set('vehicleColor', e.target.value)} maxLength={20} placeholder="Vermelha" />
          </Field>
        </div>
      )}
    </fieldset>
  );
}

/** Cartão da tela inicial: mostra o veículo e deixa trocar (vale para todas as lojas). */
export function VehicleCard({ vehicle, onSaved }: { vehicle: CourierVehicle | null; onSaved: () => void }) {
  // sem veículo (conta antiga): já abre para preencher
  const [editing, setEditing] = useState(!vehicle);
  const [form, setForm] = useState<VehicleForm>(vehicleForm(vehicle));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = vehicleProblem(form);
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    try {
      await courierAppApi('/me/vehicle', { method: 'PUT', json: vehiclePayload(form) });
      setEditing(false);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!editing && vehicle) {
    const Icon = ICON[vehicle.type];
    return (
      <section className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-zinc-200">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100">
          <Icon aria-hidden className="h-5 w-5 text-zinc-700" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-zinc-500">Seu veículo</span>
          <span className="block truncate font-semibold">{vehicleText(vehicle)}</span>
        </span>
        <button
          onClick={() => (setForm(vehicleForm(vehicle)), setEditing(true))}
          className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-zinc-600 hover:bg-zinc-100"
        >
          <Pencil aria-hidden className="h-4 w-4" />
          Alterar
        </button>
      </section>
    );
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
      {!vehicle && <p className="text-sm text-zinc-600">As lojas precisam saber com qual veículo você faz as entregas.</p>}
      <VehicleFields value={form} onChange={setForm} />
      {vehicle && <p className="text-xs text-zinc-500">A troca vale para todas as lojas em que você tem acesso.</p>}
      <Alert>{error}</Alert>
      <div className="flex gap-2">
        {vehicle && (
          <Button type="button" variant="ghost" onClick={() => (setEditing(false), setError(''))} className="flex-1 justify-center">
            Cancelar
          </Button>
        )}
        <Button type="submit" disabled={busy} className="flex-1 justify-center">
          {busy ? 'Salvando…' : 'Salvar veículo'}
        </Button>
      </div>
    </form>
  );
}
