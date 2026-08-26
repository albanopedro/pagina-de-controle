"use client";

import { useActionState } from "react";
import { saveSettings, type SettingsResult } from "./actions";

export type CompanySettings = {
  name: string;
  timezone: string;
  currency: "BRL" | "USD" | "EUR";
  saleSound: boolean;
  panelRotationSeconds: number;
};

const INITIAL: SettingsResult = { status: "idle" };

/** Fusos do Brasil, que cobrem o caso real. Texto livre aceitaria erro de digitação. */
const TIME_ZONES = [
  ["America/Sao_Paulo", "São Paulo (UTC−3)"],
  ["America/Manaus", "Manaus (UTC−4)"],
  ["America/Belem", "Belém (UTC−3)"],
  ["America/Fortaleza", "Fortaleza (UTC−3)"],
  ["America/Cuiaba", "Cuiabá (UTC−4)"],
  ["America/Rio_Branco", "Rio Branco (UTC−5)"],
  ["America/Noronha", "Fernando de Noronha (UTC−2)"],
] as const;

const FIELD =
  "border-border-subtle bg-surface-2 focus:border-brand w-full rounded-lg border px-4 py-2 text-sm outline-none disabled:opacity-60";

export function SettingsForm({ initial }: { initial: CompanySettings }) {
  const [result, action, pending] = useActionState(saveSettings, INITIAL);

  return (
    <form action={action} className="space-y-6">
      <fieldset disabled={pending} className="space-y-6">
        <Field label="Nome da empresa" htmlFor="name">
          <input id="name" name="name" defaultValue={initial.name} required className={FIELD} />
        </Field>

        <Field label="Fuso horário" htmlFor="timezone">
          <select id="timezone" name="timezone" defaultValue={initial.timezone} className={FIELD}>
            {TIME_ZONES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Moeda" htmlFor="currency">
          <select id="currency" name="currency" defaultValue={initial.currency} className={FIELD}>
            <option value="BRL">Real (R$)</option>
            <option value="USD">Dólar (US$)</option>
            <option value="EUR">Euro (€)</option>
          </select>
        </Field>

        <Field
          label="Rotação de painéis na TV"
          htmlFor="panelRotationSeconds"
          hint="Segundos que cada painel fica na tela antes de trocar."
        >
          <input
            id="panelRotationSeconds"
            name="panelRotationSeconds"
            type="number"
            min={5}
            max={120}
            defaultValue={initial.panelRotationSeconds}
            className={FIELD}
          />
        </Field>

        <label className="flex items-center gap-3 text-sm">
          <input
            name="saleSound"
            type="checkbox"
            defaultChecked={initial.saleSound}
            className="accent-brand size-4"
          />
          <span>
            Tocar som ao receber venda na TV
            <span className="text-content-secondary block text-xs">
              O navegador só libera áudio depois de alguém interagir com a tela ao menos uma vez.
            </span>
          </span>
        </label>
      </fieldset>

      {result.status === "error" ? <p className="text-negative text-sm">{result.message}</p> : null}
      {result.status === "saved" ? (
        <p className="text-positive text-sm">Configurações salvas.</p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="bg-brand text-surface-0 rounded-lg px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {pending ? "Salvando…" : "Salvar"}
      </button>
    </form>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? <p className="text-content-secondary text-xs">{hint}</p> : null}
    </div>
  );
}
