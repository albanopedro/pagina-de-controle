import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { ThemeProvider } from "@/components/theme/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sales Live Dashboard",
  description: "Vendas de marketplaces em tempo real.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafaf9" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

/**
 * Ler `headers()` aqui torna a árvore dinâmica — que é o que ela já é: toda
 * página do painel declara `force-dynamic`, porque nenhuma delas pode ser
 * servida de cache (são números de venda). O que se ganha em troca é o nonce
 * chegando ao `next-themes` a tempo de evitar o flash de tema claro.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>
        <ThemeProvider nonce={nonce}>{children}</ThemeProvider>
      </body>
    </html>
  );
}
