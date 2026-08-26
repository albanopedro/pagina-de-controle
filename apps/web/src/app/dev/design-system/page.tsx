import { notFound } from "next/navigation";
import { Gallery } from "./gallery";

export const metadata = { title: "Design System · Sales Live" };

/**
 * Vitrine dos componentes.
 *
 * Existe só em desenvolvimento: é ferramenta de trabalho, não superfície de
 * produto, e não deveria ficar acessível numa instalação de cliente.
 */
export default function DesignSystemPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return <Gallery />;
}
