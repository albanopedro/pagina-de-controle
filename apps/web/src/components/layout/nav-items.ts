import type { Route } from "next";

export type NavIcon =
  | "monitor"
  | "overview"
  | "orders"
  | "products"
  | "goals"
  | "integrations"
  | "settings"
  | "audit"
  | "webhooks";

/**
 * Item de menu.
 *
 * Sem recorte por papel: não há login nem permissões — o produto roda para um
 * operador só. O tipo `Route` do Next garante, em tempo de compilação, que todo
 * link aponta para uma rota real.
 *
 * Só dado serializável: o shell é Server Component e o menu é cliente, então o
 * item carrega o *nome* do ícone e o mapeamento vive do lado do cliente.
 */
export type NavItem = { href: Route; label: string; icon: NavIcon };

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/monitor", label: "Monitor Geral", icon: "monitor" },
  { href: "/overview", label: "Visão geral", icon: "overview" },
  { href: "/orders", label: "Vendas", icon: "orders" },
  { href: "/products", label: "Produtos", icon: "products" },
  { href: "/goals", label: "Metas", icon: "goals" },
  { href: "/webhooks", label: "Webhooks", icon: "webhooks" },
  { href: "/audit", label: "Histórico", icon: "audit" },
  { href: "/settings", label: "Configurações", icon: "settings" },
  { href: "/settings/integrations", label: "Integrações", icon: "integrations" },
];
