import { notFound } from "next/navigation";
import { TvPreview } from "./tv-preview";

export const metadata = { title: "Modo TV · Sales Live" };

/**
 * Prévia do shell de TV em dados fixos.
 *
 * A rota real (`/tv/[displayToken]`, com dados ao vivo) entra na Fase 3.8; esta
 * existe para conferir densidade e legibilidade numa tela grande antes disso.
 */
export default function TvPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return <TvPreview />;
}
