import { cn } from "@/lib/utils";

export type IntegrationState =
  "conectado" | "desconectado" | "token_expirado" | "sincronizando" | "sem_credencial";

/**
 * Indicador de estado da integração.
 *
 * Carrega texto **e** cor, nunca só a cor: a diferença entre "conectado" e
 * "token expirado" é a diferença entre a dashboard estar viva e estar parada há
 * dias, e ninguém deve precisar decorar qual bolinha significa o quê.
 */
const STATE = {
  conectado: { label: "Conectado", dot: "bg-positive", text: "text-positive", pulse: false },
  sincronizando: { label: "Sincronizando", dot: "bg-info", text: "text-info", pulse: true },
  token_expirado: {
    label: "Token expirado",
    dot: "bg-warning",
    text: "text-warning",
    pulse: false,
  },
  desconectado: {
    label: "Desconectado",
    dot: "bg-content-tertiary",
    text: "text-content-secondary",
    pulse: false,
  },
  sem_credencial: {
    label: "Sem credenciais",
    dot: "bg-content-tertiary",
    text: "text-content-tertiary",
    pulse: false,
  },
} as const satisfies Record<IntegrationState, unknown>;

export function StateBadge({ state }: { state: IntegrationState }) {
  const { label, dot, text, pulse } = STATE[state];

  return (
    <span
      role="status"
      data-testid="integration-state"
      data-state={state}
      className={cn("inline-flex items-center gap-2 text-sm font-medium", text)}
    >
      <span className="relative flex">
        <span className={cn("size-2 rounded-full", dot)} />
        {pulse ? (
          <span
            className={cn("absolute inset-0 animate-ping rounded-full opacity-75", dot)}
            aria-hidden
          />
        ) : null}
      </span>
      {label}
    </span>
  );
}
