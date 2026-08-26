import { AlertTriangle, Inbox, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Os cinco estados que todo widget de dados precisa cobrir.
 *
 * Estão juntos de propósito: quando moram em arquivos distantes, alguém
 * inevitavelmente implementa só o caminho feliz.
 */

export function LoadingState({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-3", className)} role="status" aria-label="Carregando">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-10 w-40" />
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton key={index} className="h-3 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-3 py-10 text-center", className)}>
      <Inbox className="text-content-tertiary size-8" aria-hidden />
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        {description && <p className="text-content-secondary text-sm">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({
  title = "Não foi possível carregar",
  description,
  onRetry,
  className,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn("flex flex-col items-center gap-3 py-10 text-center", className)}
    >
      <AlertTriangle className="text-negative size-8" aria-hidden />
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        {description && <p className="text-content-secondary text-sm">{description}</p>}
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw className="size-4" aria-hidden />
          Tentar de novo
        </Button>
      )}
    </div>
  );
}

/**
 * Dados congelados valem mais que tela vazia — desde que rotulados.
 * Numa TV, apagar os números na queda de rede é pior que mostrá-los com a hora
 * da última atualização.
 */
export function OfflineBanner({
  lastUpdatedAt,
  density = "desktop",
  className,
}: {
  lastUpdatedAt?: string;
  density?: "desktop" | "tv";
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "bg-warning/10 text-warning flex items-center justify-center gap-2 font-medium",
        density === "tv" ? "px-6 py-4 text-xl" : "px-4 py-2 text-sm",
        className,
      )}
    >
      <WifiOff className={density === "tv" ? "size-6" : "size-4"} aria-hidden />
      <span>
        Sem conexão
        {lastUpdatedAt ? ` · dados de ${lastUpdatedAt}` : null}
      </span>
    </div>
  );
}
