"use client";

import {
  BarChart3,
  Gauge,
  Boxes,
  Cable,
  LayoutDashboard,
  ScrollText,
  Settings,
  Target,
  Webhook,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { NavIcon, NavItem } from "./nav-items";

const ICONS: Record<NavIcon, typeof LayoutDashboard> = {
  monitor: Gauge,
  overview: LayoutDashboard,
  orders: BarChart3,
  products: Boxes,
  goals: Target,
  integrations: Cable,
  settings: Settings,
  audit: ScrollText,
  webhooks: Webhook,
};

const ROW = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors";

export function SidebarNav({ items }: { items: readonly NavItem[] }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Navegação principal" className="flex flex-col gap-1">
      {items.map((item) => {
        const Icon = ICONS[item.icon];

        // `/settings` não pode acender junto de `/settings/integrations`: o
        // prefixo bate, e dois itens marcados como página corrente fazem o
        // leitor de tela anunciar duas.
        const active =
          pathname === item.href ||
          (pathname.startsWith(`${item.href}/`) &&
            !items.some((other) => other !== item && other.href === pathname));

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              ROW,
              active
                ? "bg-brand/10 text-brand"
                : "text-content-secondary hover:bg-surface-2 hover:text-content-primary",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
