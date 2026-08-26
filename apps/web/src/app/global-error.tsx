"use client";

/**
 * Rede de segurança final: uma falha no próprio layout raiz.
 *
 * Substitui o `<html>` inteiro, então não pode contar com nada da aplicação —
 * nem o provedor de tema, nem os tokens de cor, nem os componentes. Por isso o
 * estilo vem embutido: se o CSS não carregou, é justamente aqui que se descobre.
 *
 * Só entra em cena quando o `error.tsx` do painel não dá conta, o que na prática
 * significa um problema de build ou de arquivo estático — não de dados.
 *
 * O botão recarrega em vez de chamar o `reset()` do Next, pelo mesmo motivo do
 * `error.tsx` do painel: recarregar refaz o pedido ao servidor do zero.
 */
export default function ErroGlobal({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="pt-BR">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0a0a0a",
          color: "#fafafa",
          fontFamily: "system-ui, -apple-system, sans-serif",
          padding: "2rem",
        }}
      >
        <div style={{ maxWidth: "32rem", textAlign: "center" }}>
          <h1 style={{ fontSize: "1.4rem", marginBottom: "0.75rem" }}>O painel não abriu</h1>
          <p style={{ color: "#a3a3a3", lineHeight: 1.6, marginBottom: "1.5rem" }}>
            Feche esta janela, abra o atalho do painel outra vez e aguarde alguns segundos. Se o
            problema continuar, o serviço precisa ser reiniciado.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              background: "#e8590c",
              color: "#fff",
              border: "none",
              borderRadius: "0.5rem",
              padding: "0.7rem 1.4rem",
              fontSize: "0.9rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Tentar de novo
          </button>
          {error.digest ? (
            <p style={{ color: "#737373", fontSize: "0.75rem", marginTop: "1.25rem" }}>
              Código para diagnóstico: {error.digest}
            </p>
          ) : null}
        </div>
      </body>
    </html>
  );
}
