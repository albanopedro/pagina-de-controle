import { ThemeToggle } from "@/components/theme/theme-toggle";
import { MobileNav } from "./mobile-nav";
import { NAV_ITEMS } from "./nav-items";
import { SidebarNav } from "./sidebar-nav";

/**
 * Shell do painel administrativo: sidebar fixa no desktop, conteúdo rolável.
 * O modo TV usa outro shell — sem menu, sem chrome.
 *
 * A altura é **exata** (`h-dvh`), não mínima, e a rolagem vive no `<main>`.
 * Com `min-h-dvh` o shell crescia junto com o conteúdo, e uma página que pede
 * `h-full` acabava medindo contra um pai que estava crescendo por causa dela —
 * o Monitor Geral nunca conseguia caber. Assim a região de conteúdo tem altura
 * definida e cada página decide o que fazer com ela: o monitor preenche, as
 * demais rolam por dentro.
 */
export function DashboardShell({
  companyName,
  children,
}: {
  companyName: string;
  children: React.ReactNode;
}) {
  const items = NAV_ITEMS;

  return (
    <div className="bg-background flex h-dvh overflow-hidden">
      <aside className="border-border-subtle bg-sidebar hidden w-64 shrink-0 flex-col border-r p-4 lg:flex">
        <div className="px-3 py-2">
          <p className="text-brand text-xs font-semibold tracking-[0.2em] uppercase">Sales Live</p>
          <p className="mt-1 truncate font-semibold">{companyName}</p>
        </div>

        <div className="mt-6 flex-1">
          <SidebarNav items={items} />
        </div>

        <div className="border-border-subtle border-t px-3 pt-4">
          <ThemeToggle />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-border-subtle flex items-center justify-between gap-4 border-b px-4 py-3 lg:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <MobileNav items={items} companyName={companyName} />
            <p className="truncate font-semibold">{companyName}</p>
          </div>
          <ThemeToggle />
        </header>

        {/* A rolagem vive aqui, e não na janela: assim uma página filha pode
            pedir `h-full` e receber uma altura real. O Monitor Geral usa isso
            para preencher a tela; as demais páginas rolam dentro desta região. */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  );
}
