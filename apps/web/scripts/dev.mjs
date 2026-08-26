import { spawn } from "node:child_process";

/**
 * `next dev` com o host resolvido em JavaScript.
 *
 * O script original usava `--hostname ${WEB_BIND_HOST:-127.0.0.1}`, que é
 * expansão de shell POSIX. O turbo executa os scripts de pacote pelo shell do
 * sistema — `cmd.exe` no Windows —, que não expande isso: o literal chegava ao
 * Next como nome de host e o servidor morria com
 * `getaddrinfo ENOTFOUND ${WEB_BIND_HOST:-127.0.0.1}`.
 *
 * O padrão é 127.0.0.1, e não 0.0.0.0, de propósito: não há login (ADR-004),
 * então escutar na rede publicaria a dashboard inteira — faturamento, pedidos e
 * auditoria, com escrita junto — para todo aparelho do mesmo Wi-Fi.
 */
const host = process.env.WEB_BIND_HOST || "127.0.0.1";
const porta = process.env.WEB_PORT || "3000";

// `shell: true` porque `next` é um shim de node_modules/.bin, e no Windows
// quem é executável é o `.CMD` — spawn direto falha com ENOENT.
spawn("next", ["dev", "--port", porta, "--hostname", host], {
  stdio: "inherit",
  shell: true,
}).on("exit", (codigo) => process.exit(codigo ?? 0));
