import Link from "next/link";

/**
 * Endereço que não existe.
 *
 * Aparece sobretudo depois da remoção do login: um favorito antigo apontando
 * para `/sign-in`, `/users` ou `/integrations` cai aqui. Em vez de um 404 seco,
 * a tela devolve a pessoa para o painel.
 */
export default function NaoEncontrado() {
  return (
    <main className="bg-background text-content-primary flex min-h-dvh items-center justify-center p-6">
      <div className="border-border-subtle bg-surface-1 w-full max-w-md space-y-4 rounded-xl border p-8 text-center">
        <p className="text-brand text-sm font-semibold tracking-[0.2em] uppercase">Sales Live</p>
        <h1 className="text-xl font-bold">Esta página não existe</h1>
        <p className="text-content-secondary text-sm">
          O endereço pode ter mudado. Alguns atalhos antigos deixaram de valer quando o acesso por
          login foi removido.
        </p>
        <Link
          href="/monitor"
          className="bg-brand text-surface-0 inline-block rounded-lg px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
        >
          Ir para o Monitor Geral
        </Link>
      </div>
    </main>
  );
}
