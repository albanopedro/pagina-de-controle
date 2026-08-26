import { NextResponse, type NextRequest } from "next/server";

/**
 * Cabeçalhos de segurança e CSP com nonce por requisição.
 *
 * A política de script usa `'nonce-<valor>' 'self'` (sem `'unsafe-inline'`).
 * O Next extrai o nonce do cabeçalho `Content-Security-Policy` **do request**
 * (o parser está em `next/dist/server/app-render/get-script-nonce-from-header`)
 * e aplica `nonce="..."` nos scripts inline que ele mesmo injeta. Por isso o
 * CSP precisa ser encaminhado em `NextResponse.next({ request: { headers } })`
 * e não só no response — foi isso que faltava na tentativa anterior, que nunca
 * propagou o cabeçalho para o render.
 *
 * `style-src 'unsafe-inline'` permanece: o Tailwind injeta atributos de estilo
 * em runtime, e `style-src-attr` não aceita nonce — apenas `<style>` aceita.
 *
 * Em desenvolvimento a política afrouxa: o Fast Refresh usa `eval`, e uma CSP
 * estrita ali só produziria erro de console sem proteger nada — o servidor de
 * desenvolvimento não vai para produção.
 */
export function middleware(request: NextRequest) {
  const isDev = process.env.NODE_ENV === "development";

  // Nonce CSP válido (base64). UUID é 128 bits de aleatoriedade — suficiente
  // para não ser adivinhado, e funciona no runtime do middleware.
  const nonce = crypto.randomUUID();

  /**
   * HTTPS **de verdade**, e não "é build de produção".
   *
   * `upgrade-insecure-requests` e HSTS presumem que existe TLS do outro lado.
   * Servidos em `http://` puro eles não protegem nada e quebram a página: o
   * primeiro faz o navegador reescrever todo subrecurso para `https://`, onde
   * não há servidor, e o resultado é o HTML sem CSS nem JavaScript.
   *
   * O Chromium tem exceção para `localhost` e ignora a diretiva; o Safari não.
   * Então o defeito é invisível em metade dos navegadores — foi assim que ele
   * passou por aqui, e só apareceu quando o atalho de produção parou de rodar
   * em `NODE_ENV=development`, que era o que mantinha os dois desligados por
   * acidente.
   *
   * Numa instalação atrás de TLS os dois voltam sozinhos, sem tocar em nada.
   */
  const protocoloEncaminhado = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const isHttps = (protocoloEncaminhado ?? request.nextUrl.protocol.replace(":", "")) === "https";

  const socketOrigin = process.env["NEXT_PUBLIC_SOCKET_URL"] ?? "";
  const apiOrigin = process.env["NEXT_PUBLIC_API_URL"] ?? "";

  // O Socket.IO abre `ws://` ou `wss://`, e `connect-src` casa por esquema: a
  // origem em `http://` não autoriza a mesma origem em `ws://`. Sem esta
  // conversão o socket é bloqueado em produção — e só em produção, porque o
  // desenvolvimento libera `ws:` inteiro.
  const socketWs = socketOrigin.replace(/^http/, "ws");

  const csp = [
    `default-src 'self'`,
    // Nonce por requisição. `unsafe-eval` só em desenvolvimento, onde o Fast
    // Refresh depende dele. O navegador ignora `'unsafe-inline'` quando há
    // nonce presente, então ele é simplesmente omitido.
    `script-src 'self' 'nonce-${nonce}'${isDev ? " 'unsafe-eval'" : ""}`,
    // Tailwind injeta estilo inline em runtime; não há nonce que o cubra.
    `style-src 'self' 'unsafe-inline'`,
    // Imagem de anúncio vem do CDN do marketplace, que muda sem aviso.
    `img-src 'self' data: https:`,
    `font-src 'self' data:`,
    // Sem repetição: `NEXT_PUBLIC_API_URL` e `NEXT_PUBLIC_SOCKET_URL` apontam
    // para o mesmo lugar nesta instalação, e o cabeçalho saía com a origem
    // duplicada. Não quebrava nada, mas um CSP que ninguém consegue ler é um
    // CSP que ninguém vai auditar.
    [
      "connect-src 'self'",
      ...[...new Set([apiOrigin, socketOrigin, socketWs])].filter(Boolean),
      ...(isDev ? ["ws:", "http:"] : []),
    ].join(" "),
    `frame-ancestors 'none'`,
    `form-action 'self'`,
    `base-uri 'self'`,
    `object-src 'none'`,
    ...(isHttps ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  // O nonce é extraído do header do REQUEST pelo render do Next, então o CSP
  // precisa seguir adiante nos request headers — e também ir no response para
  // o navegador.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("Content-Security-Policy", csp);
  /**
   * O mesmo nonce, avulso, para quem precisa dele no render.
   *
   * O Next cobre sozinho os scripts que ele injeta, mas não os de biblioteca:
   * o `next-themes` insere um script inline **bloqueante**, que aplica a classe
   * de tema antes da primeira pintura, e ele nasce sem nonce. Bloqueado pela
   * CSP, a página pinta no tema claro e só escurece depois da hidratação — um
   * flash branco a cada carregamento, num painel feito para ficar aceso o dia
   * inteiro. O layout raiz lê esta chave e repassa ao provider.
   *
   * Avulso em vez de reextraído do CSP: o layout não deveria precisar conhecer
   * o formato da política para descobrir um valor que já é conhecido aqui.
   */
  requestHeaders.set("x-nonce", nonce);

  const response = NextResponse.next({ request: { headers: requestHeaders } });

  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  // Nada aqui usa câmera, microfone ou localização.
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  // Só sob TLS. Um HSTS entregue por `http://` é ignorado pelo navegador por
  // especificação, então mandá-lo aqui seria ruído — e o dia em que deixasse de
  // ser ignorado, trancaria o painel fora do ar.
  if (isHttps) {
    response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  }

  return response;
}

export const config = {
  matcher: [
    /**
     * Tudo, menos o que não renderiza HTML.
     *
     * Rotas de API e arquivos estáticos não precisam de CSP, e o custo de
     * gerar nonce para cada asset seria pago em toda requisição.
     */
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
