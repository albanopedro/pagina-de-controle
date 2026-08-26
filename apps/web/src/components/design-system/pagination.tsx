import type { Route } from "next";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Paginação por link, não por estado.
 *
 * A página vive na URL: recarregar, compartilhar ou voltar no navegador levam
 * ao mesmo lugar. Um `useState` aqui perderia as três coisas em troca de nada.
 *
 * O destino é montado como objeto porque `typedRoutes` verifica o caminho mas
 * não consegue verificar uma query string concatenada à mão.
 */
export function Pagination({
  page,
  pageSize,
  total,
  basePath,
  filters = {},
}: {
  page: number;
  pageSize: number;
  total: number;
  basePath: Route;
  /** Filtros ativos, preservados ao trocar de página. */
  filters?: Record<string, string | undefined>;
}) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  if (lastPage <= 1) return null;

  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  const query = (target: number) => {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(filters)) if (value) result[key] = value;
    if (target > 1) result["page"] = String(target);
    return result;
  };

  return (
    <nav className="flex items-center justify-between gap-4" aria-label="Paginação">
      <p className="text-content-secondary text-sm">
        {first}–{last} de {total}
      </p>

      <div className="flex items-center gap-2">
        <PageLink pathname={basePath} query={query(page - 1)} disabled={page <= 1}>
          Anterior
        </PageLink>
        <span className="text-content-secondary px-2 text-sm">
          {page} / {lastPage}
        </span>
        <PageLink pathname={basePath} query={query(page + 1)} disabled={page >= lastPage}>
          Próxima
        </PageLink>
      </div>
    </nav>
  );
}

function PageLink({
  pathname,
  query,
  disabled,
  children,
}: {
  pathname: Route;
  query: Record<string, string>;
  disabled: boolean;
  children: React.ReactNode;
}) {
  const className = cn(
    "border-border-subtle rounded-lg border px-3 py-1.5 text-sm transition-colors",
    disabled
      ? "text-content-tertiary pointer-events-none opacity-50"
      : "text-content-secondary hover:text-content-primary",
  );

  // `<span>` em vez de link desabilitado: um `<a>` sem destino continua
  // recebendo foco do teclado e confunde leitor de tela.
  if (disabled) return <span className={className}>{children}</span>;

  return (
    <Link href={{ pathname, query }} className={className}>
      {children}
    </Link>
  );
}
