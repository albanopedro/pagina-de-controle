/** Rótulos e tons dos status de webhook. O enum do banco não é texto de interface. */
export const WEBHOOK_STATUS_LABEL: Record<string, string> = {
  RECEIVED: "Na fila",
  PROCESSED: "Processado",
  FAILED: "Falhou",
  IGNORED: "Ignorado",
};

export const WEBHOOK_STATUS_TONE: Record<string, string> = {
  RECEIVED: "text-content-secondary",
  PROCESSED: "text-positive",
  FAILED: "text-negative",
  IGNORED: "text-content-tertiary",
};
