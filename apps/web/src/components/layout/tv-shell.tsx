import { LiveIndicator, type ConnectionState } from "@/components/design-system/live-indicator";
import { OfflineBanner } from "@/components/design-system/states";

/**
 * Shell do modo TV: tela cheia, sem navegação, escuro forçado.
 *
 * Fica ligado por semanas sem ninguém por perto, então o cabeçalho carrega as
 * duas informações que provam que a tela não travou: a hora e o estado da conexão.
 */
export function TvShell({
  companyName,
  clock,
  connection,
  lastUpdatedAt,
  soundOn,
  onToggleSound,
  children,
}: {
  companyName: string;
  clock: string;
  connection: ConnectionState;
  lastUpdatedAt?: string;
  soundOn?: boolean;
  onToggleSound?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="dark bg-surface-0 text-content-primary flex h-dvh flex-col overflow-hidden">
      {connection === "offline" && <OfflineBanner density="tv" lastUpdatedAt={lastUpdatedAt} />}

      <header className="flex shrink-0 items-start justify-between gap-8 px-10 pt-8 pb-5">
        <div>
          <h1 className="text-5xl font-bold tracking-tight">
            <span className="text-brand">VENDAS</span> DE HOJE AO VIVO
          </h1>
          <p className="text-content-secondary mt-1 text-2xl">{companyName}</p>
        </div>

        <div className="flex items-center gap-8">
          {onToggleSound ? (
            <button
              type="button"
              onClick={onToggleSound}
              // O clique é também o que libera o áudio: navegadores bloqueiam som
              // antes de qualquer interação, e uma TV em quiosque nunca recebe uma.
              className="border-border-subtle text-content-secondary hover:text-content-primary rounded-full border px-4 py-2 text-lg transition-colors"
              aria-pressed={soundOn}
              aria-label={soundOn ? "Desativar som de venda" : "Ativar som de venda"}
            >
              {soundOn ? "♪ som ligado" : "♪ som desligado"}
            </button>
          ) : null}
          <LiveIndicator state={connection} density="tv" />
          <span className="tabular text-5xl font-bold">{clock}</span>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-hidden px-10 pb-8">{children}</main>
    </div>
  );
}
