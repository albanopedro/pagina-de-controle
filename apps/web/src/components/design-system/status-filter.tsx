import type { Route } from "next";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Filtro por links, não por `<select>`.
 *
 * Cada opção é um endereço: dá para compartilhar "as vendas canceladas de
 * hoje", e o botão voltar funciona. Um select exigiria JavaScript no cliente
 * para fazer menos.
 */
export function StatusFilter({
  basePath,
  current,
  options,
  paramName = "status",
}: {
  basePath: Route;
  current: string | undefined;
  options: { value: string; label: string }[];
  paramName?: string;
}) {
  // Trocar de filtro volta para a primeira página: manter `page=4` ao filtrar
  // levaria a uma página que provavelmente não existe no novo recorte.
  const href = (value?: string) => ({
    pathname: basePath,
    query: value ? { [paramName]: value } : {},
  });

  return (
    <div className="flex flex-wrap gap-2">
      <Option href={href()} active={!current}>
        Todos
      </Option>
      {options.map((option) => (
        <Option key={option.value} href={href(option.value)} active={current === option.value}>
          {option.label}
        </Option>
      ))}
    </div>
  );
}

function Option({
  href,
  active,
  children,
}: {
  href: { pathname: Route; query: Record<string, string> };
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      // "true" e não "page": a página atual é a da sidebar. Dois elementos
      // marcados como página corrente fazem o leitor de tela anunciar duas.
      aria-current={active ? "true" : undefined}
      className={cn(
        "rounded-full border px-3 py-1.5 text-sm transition-colors",
        active
          ? "border-brand text-brand"
          : "border-border-subtle text-content-secondary hover:text-content-primary",
      )}
    >
      {children}
    </Link>
  );
}
