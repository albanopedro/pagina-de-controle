"use client";

import { cn } from "@/lib/utils";

export type ConnectionState = "online" | "reconnecting" | "offline";

const STATE = {
  online: { label: "ao vivo", dot: "bg-positive", text: "text-positive", pulse: true },
  reconnecting: { label: "reconectando", dot: "bg-warning", text: "text-warning", pulse: true },
  offline: { label: "sem conexão", dot: "bg-negative", text: "text-negative", pulse: false },
} as const;

/**
 * Estado da conexão em tempo real.
 *
 * Numa TV sem ninguém por perto, é o único sinal de que os números ainda são de
 * agora. Por isso o rótulo é textual, não só uma bolinha colorida.
 */
export function LiveIndicator({
  state,
  density = "desktop",
  className,
}: {
  state: ConnectionState;
  density?: "desktop" | "tv";
  className?: string;
}) {
  const { label, dot, text, pulse } = STATE[state];
  const tv = density === "tv";

  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="live-indicator"
      data-state={state}
      className={cn(
        "inline-flex items-center gap-2 font-medium",
        text,
        tv ? "text-xl" : "text-sm",
        className,
      )}
    >
      <span className="relative flex">
        <span className={cn("rounded-full", dot, tv ? "size-3" : "size-2")} />
        {pulse && (
          <span
            className={cn("absolute inset-0 animate-ping rounded-full opacity-75", dot)}
            aria-hidden
          />
        )}
      </span>
      {label}
    </span>
  );
}
