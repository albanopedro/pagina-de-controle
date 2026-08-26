import { describe, expect, it } from "vitest";
import { apiEnvSchema } from "./api";

/**
 * O ambiente mínimo que o schema exige. Cada teste sobrepõe só o que examina.
 */
const BASE = {
  NODE_ENV: "production",
  LOG_LEVEL: "info",
  API_URL: "http://localhost:3333",
  APP_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://sld:sld@localhost:5432/sld?schema=public",
  REDIS_URL: "redis://localhost:6379",
  ENCRYPTION_KEY: "a".repeat(64),
} as const;

/**
 * `BIND_HOST` não é preferência de configuração: é o controle de acesso.
 *
 * Não existe autenticação neste produto (ADR-004), então a interface de escuta
 * é a única coisa entre o faturamento e qualquer aparelho da rede local. A API
 * já escutou em `0.0.0.0` fixo, e o defeito era invisível de dentro da máquina
 * — de `localhost` tudo funciona igual nos dois casos. Só aparece quando
 * alguém pede a URL de outro aparelho, que é exatamente quando já vazou.
 *
 * Por isso o padrão está travado por teste, e não só por comentário.
 */
describe("BIND_HOST", () => {
  it("sem valor no ambiente, escuta só na própria máquina", () => {
    const env = apiEnvSchema.parse(BASE);

    expect(env.BIND_HOST).toBe("127.0.0.1");
  });

  it("aceita abertura deliberada, para o Docker e para a TV em outro aparelho", () => {
    // Dentro de um container, 127.0.0.1 seria inalcançável pelos outros
    // serviços — o compose precisa poder sobrepor.
    const env = apiEnvSchema.parse({ ...BASE, BIND_HOST: "0.0.0.0" });

    expect(env.BIND_HOST).toBe("0.0.0.0");
  });

  it("recusa valor vazio em vez de cair num padrão do runtime", () => {
    // String vazia chega a `app.listen(port, "")`, onde o Node volta a escutar
    // em todas as interfaces — o defeito original, por um caminho silencioso.
    expect(() => apiEnvSchema.parse({ ...BASE, BIND_HOST: "" })).toThrow();
  });
});

/**
 * `TRUST_PROXY` decide de onde vem o IP do cliente, e o IP é o recorte padrão
 * do rate limit. Ligado sem proxy na frente, um `X-Forwarded-For` forjado passa
 * a valer como origem e a cota deixa de conter qualquer coisa.
 */
describe("TRUST_PROXY", () => {
  it("vem desligado", () => {
    expect(apiEnvSchema.parse(BASE).TRUST_PROXY).toBe(false);
  });

  it("entende os formatos que o Express aceita", () => {
    const saltos = apiEnvSchema.parse({ ...BASE, TRUST_PROXY: "1" });
    expect(saltos.TRUST_PROXY).toBe(1);

    const lista = apiEnvSchema.parse({ ...BASE, TRUST_PROXY: "loopback, 10.0.0.0/8" });
    expect(lista.TRUST_PROXY).toBe("loopback, 10.0.0.0/8");

    expect(apiEnvSchema.parse({ ...BASE, TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
  });
});
