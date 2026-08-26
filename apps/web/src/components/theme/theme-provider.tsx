"use client";

import { ThemeProvider as NextThemeProvider } from "next-themes";

/**
 * O tema é escolhido pelo sistema por padrão. O modo TV força escuro no próprio
 * layout — uma tela de 65" ligada 24h não deve clarear ao meio-dia.
 *
 * O `nonce` não é opcional na prática: o `next-themes` injeta um script inline
 * bloqueante para aplicar a classe antes da primeira pintura, e sem nonce a CSP
 * o bloqueia — a página nasce clara e só escurece na hidratação. Vem do
 * middleware, via cabeçalho `x-nonce`.
 */
export function ThemeProvider({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  return (
    <NextThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      nonce={nonce}
    >
      {children}
    </NextThemeProvider>
  );
}
