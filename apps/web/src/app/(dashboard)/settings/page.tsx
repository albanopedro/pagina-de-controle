import { callApi } from "@/lib/api-client";
import { SettingsForm, type CompanySettings } from "./settings-form";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const settings = await callApi<CompanySettings>("/settings");

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Configurações</h1>
        <p className="text-content-secondary">
          O fuso horário define o que é &ldquo;hoje&rdquo; para faturamento, metas e gráficos.
        </p>
      </header>

      <SettingsForm initial={settings} />
    </div>
  );
}
