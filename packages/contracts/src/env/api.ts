import { z } from "zod";
import {
  encryptionKeySchema,
  logLevelSchema,
  nodeEnvSchema,
  portSchema,
  postgresUrlSchema,
  redisUrlSchema,
  urlSchema,
} from "./shared";

/**
 * Ambiente do serviço NestJS.
 *
 * Cada variável entra aqui na fase em que passa a ser lida — validar algo que
 * ninguém consome só produz falha de boot sem motivo.
 */
export const apiEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  LOG_LEVEL: logLevelSchema,

  API_PORT: portSchema.default(3333),
  API_URL: urlSchema,
  APP_URL: urlSchema,

  /**
   * Interface de escuta. `127.0.0.1` por padrão — só a própria máquina alcança.
   *
   * Não é ajuste de conveniência: **não existe autenticação neste produto**
   * (ADR-004), então a interface de escuta *é* o controle de acesso. Escutando
   * em `0.0.0.0`, qualquer aparelho da rede local — visita com a senha do
   * Wi-Fi, celular, TV, câmera — lê faturamento, pedidos e auditoria, e também
   * escreve: não há camada que distinga um cliente do outro.
   *
   * O produto roda numa máquina só, com a TV no mesmo computador, então escutar
   * na rede não compra nada. Quem precisar abrir (uma TV em outro aparelho)
   * troca aqui **de propósito**, sabendo que está publicando dado sem senha.
   *
   * No Docker o valor precisa ser `0.0.0.0`: dentro do container, `127.0.0.1`
   * seria inalcançável para os outros serviços. O `docker-compose.yml` já
   * define; a fronteira lá é a porta publicada, restrita a `127.0.0.1` no host.
   */
  BIND_HOST: z.string().min(1).default("127.0.0.1"),

  DATABASE_URL: postgresUrlSchema,
  REDIS_URL: redisUrlSchema,

  /** Cofre de tokens de marketplace. Gerar com `openssl rand -hex 32`. */
  ENCRYPTION_KEY: encryptionKeySchema,
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().positive().default(1),
  /**
   * Chaves anteriores, mantidas só até `pnpm rotate-keys` regravar tudo com a
   * atual. Formato "versão:chave" separado por vírgula — sem isto, uma linha
   * ainda não migrada fica ilegível assim que a chave antiga sai do ambiente.
   */
  ENCRYPTION_KEYS_PREVIOUS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .reduce<Record<number, string>>((acc, entry) => {
          const [version, key] = entry.split(":");
          if (version && key) acc[Number(version)] = key;
          return acc;
        }, {}),
    ),

  // Credenciais de marketplace são opcionais: sem elas o canal simplesmente não
  // é registrado, e o ambiente sobe com o simulador.
  ML_CLIENT_ID: z.string().min(1).optional(),
  ML_CLIENT_SECRET: z.string().min(1).optional(),

  /** Origens liberadas para CORS e para o handshake do Socket.IO. */
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),

  /**
   * Confiar ou não no cabeçalho `X-Forwarded-For` para obter o IP do cliente.
   *
   * DESLIGADO por padrão: numa instalação sem proxy, qualquer máquina da rede
   * poderia enviar um `X-Forwarded-For` falso e burlar o rate limit e a
   * auditoria (o Express usaria o endereço forjado como IP do cliente).
   *
   * Só habilite ao colocar a API atrás de um proxy (ex.: Caddy): `1` (um salto),
   * `true`, um número de saltos, ou uma lista de proxies confiáveis (ex.:
   * `loopback, 10.0.0.0/8`).
   */
  TRUST_PROXY: z
    .string()
    .default("false")
    .transform((value): boolean | number | string => {
      const v = value.trim();
      if (v === "" || v === "false") return false;
      if (v === "true") return true;
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 ? n : v;
    }),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;
