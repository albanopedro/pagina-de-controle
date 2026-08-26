"use client";

import { MenuIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { NavItem } from "./nav-items";
import { SidebarNav } from "./sidebar-nav";

/**
 * Navegação em gaveta, abaixo do ponto de quebra onde a sidebar some.
 *
 * Sem isto, a versão mobile não tinha nenhuma forma de sair da tela em que
 * carregou — o cabeçalho mostrava só o nome da empresa. Reaproveita o mesmo
 * `SidebarNav` do desktop em vez de duplicar a lista de itens: um item novo no
 * menu passa a existir nos dois lugares de graça.
 */
export function MobileNav({
  items,
  companyName,
}: {
  items: readonly NavItem[];
  companyName: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Fecha sozinho ao navegar: sem isto, cada link exigiria saber que vive
  // dentro de uma gaveta e chamar `setOpen(false)` por conta própria.
  //
  // Ajustado durante o render, não num efeito: é o padrão que o próprio React
  // recomenda para "resetar estado quando uma prop muda" — corrige antes de
  // pintar a tela, sem o ciclo extra de um efeito disparando outro render.
  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setOpen(false);
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <Button variant="ghost" size="icon" aria-label="Abrir menu" onClick={() => setOpen(true)}>
        <MenuIcon />
      </Button>

      <SheetContent side="left" className="bg-sidebar flex w-72 flex-col gap-0 p-4">
        <SheetHeader className="p-0 pb-6 text-left">
          <SheetTitle className="text-brand text-xs font-semibold tracking-[0.2em] uppercase">
            Sales Live
          </SheetTitle>
          <SheetDescription className="text-content-primary truncate text-sm font-semibold">
            {companyName}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto">
          <SidebarNav items={items} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
