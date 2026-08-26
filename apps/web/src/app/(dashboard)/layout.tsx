import { DashboardLive } from "@/components/layout/dashboard-live";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { getCompany } from "@/lib/company";

export const dynamic = "force-dynamic";

/**
 * Shell do painel.
 *
 * Não há checagem de sessão: o produto roda para um operador só, numa rede
 * local, e abre direto na dashboard. O layout resolve a empresa da instalação
 * porque o cabeçalho mostra o nome dela.
 *
 * `DashboardLive` mantém o painel em tempo real: sem ele, as páginas só
 * mostravam dados novos ao navegar ou recarregar.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const company = await getCompany();

  return (
    <DashboardShell companyName={company.name}>
      <DashboardLive>{children}</DashboardLive>
    </DashboardShell>
  );
}
