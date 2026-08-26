import { RouteHandlerLink } from "@/components/route-handler-link";
import { callApi } from "@/lib/api-client";
import { getServerEnv } from "@/lib/env.server";
import { formatDateTime } from "@/lib/format";
import { disconnectMarketplace } from "./actions";
import { CredentialForm } from "./credential-form";
import { StateBadge, type IntegrationState } from "./state-badge";

export const dynamic = "force-dynamic";

type Integration = {
  marketplaceId: string;
  label: string;
  state: IntegrationState;
  credentialSource: "company" | "platform" | "none";
  connectionId: string | null;
  externalAccountId: string | null;
  lastSyncAt: string | null;
  expiresAt: string | null;
  statusReason: string | null;
};

type Credential = { marketplaceId: string; clientId: string };

export const metadata = { title: "Integrações · Sales Live Dashboard" };

/**
 * Conexão com os marketplaces.
 *
 * É a única autenticação que sobrou no produto — e é com terceiros, não com o
 * sistema: você entra no site oficial do canal, autoriza o aplicativo, e o que
 * volta é um token de curta duração. Nenhuma senha de marketplace passa por
 * aqui, em momento nenhum.
 */
export default async function IntegrationsPage() {
  const [{ integrations }, credentials] = await Promise.all([
    callApi<{ integrations: Integration[] }>("/connections"),
    callApi<Credential[]>("/marketplace-credentials"),
  ]);

  const appUrl = getServerEnv().APP_URL.replace(/\/$/, "");

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Integrações</h1>
        <p className="text-content-secondary">
          Conecte suas contas de marketplace. Você autentica no site oficial do canal — sua senha
          nunca passa por aqui, e o sistema guarda apenas o token que o OAuth devolve.
        </p>
      </header>

      <ul className="flex flex-col gap-4">
        {integrations.map((integration) => (
          <IntegrationCard
            key={integration.marketplaceId}
            integration={integration}
            credential={credentials.find(
              (item) => item.marketplaceId === integration.marketplaceId,
            )}
            appUrl={appUrl}
          />
        ))}
      </ul>
    </div>
  );
}

function IntegrationCard({
  integration,
  credential,
  appUrl,
}: {
  integration: Integration;
  credential: Credential | undefined;
  appUrl: string;
}) {
  const slug = integration.marketplaceId.toLowerCase().replace(/_/g, "-");
  const conectado = integration.connectionId !== null;
  const podeConectar = integration.credentialSource !== "none";

  return (
    <li className="border-border-subtle bg-surface-1 rounded-xl border p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">{integration.label}</h2>
            <StateBadge state={integration.state} />
          </div>

          <p className="text-content-secondary text-sm">
            {integration.externalAccountId
              ? `Conta ${integration.externalAccountId}`
              : "Nenhuma conta conectada"}
          </p>

          <p className="text-content-tertiary text-sm">
            {integration.lastSyncAt
              ? `Última sincronização em ${formatDateTime(new Date(integration.lastSyncAt))}`
              : conectado
                ? "Primeira sincronização em andamento"
                : "Nunca sincronizado"}
          </p>

          {integration.statusReason ? (
            <p className="text-negative text-sm">{integration.statusReason}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {podeConectar ? (
            <RouteHandlerLink
              href={`/api/oauth/${slug}`}
              className="bg-brand text-surface-0 rounded-lg px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-90"
            >
              {/* Reconectar é o mesmo fluxo OAuth. O rótulo muda porque a
                  intenção é outra: renovar um acesso que existia. */}
              {conectado ? "Reconectar" : "Conectar"}
            </RouteHandlerLink>
          ) : null}

          {conectado ? (
            <form action={disconnectMarketplace}>
              <input type="hidden" name="connectionId" value={integration.connectionId ?? ""} />
              <button
                type="submit"
                className="border-border-subtle text-content-secondary hover:text-negative hover:border-negative rounded-lg border px-4 py-2 text-sm transition-colors"
              >
                Desconectar
              </button>
            </form>
          ) : null}
        </div>
      </div>

      <div className="border-border-subtle mt-4 border-t pt-4">
        <CredentialForm
          marketplaceId={integration.marketplaceId}
          label={integration.label}
          {...(credential ? { configured: credential } : {})}
          callbackUrl={`${appUrl}/api/oauth/${slug}/callback`}
        />
      </div>
    </li>
  );
}
