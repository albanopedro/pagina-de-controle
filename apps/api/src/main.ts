import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { EnvValidationError } from "@sld/contracts/env";
import { loadRootEnv } from "@sld/contracts/node";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module";
import { CorsIoAdapter } from "./modules/realtime/cors-io.adapter";
import { loadApiEnv } from "./config/env";

async function bootstrap(): Promise<void> {
  loadRootEnv();
  // Antes do Nest: erro de ambiente vira mensagem legível, não stack trace de DI.
  const env = loadApiEnv();

  // `rawBody` guarda os bytes originais da requisição antes do parse. É
  // requisito da verificação de webhook, não conveniência: a Shopee assina
  // `url|corpo`, e reserializar o JSON muda ordem de chave, espaçamento e
  // escape de unicode — a assinatura nunca conferiria. Sem isto o
  // WebhookController cai num fallback `JSON.stringify(req.body)` e **todo**
  // push da Shopee é recusado, em silêncio, porque a resposta é 200 de propósito.
  const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });

  app.useLogger(app.get(Logger));
  /**
   * IP do cliente (rate limit e auditoria). Desligado por padrão: sem proxy, um
   * `X-Forwarded-For` forjado viraria o IP do cliente e burlaria o rate limit.
   * Habilite só ao colocar a API atrás de Caddy/nginx (ver TRUST_PROXY no env).
   */
  const httpApp = app.getHttpAdapter().getInstance() as {
    set(setting: string, value: unknown): void;
  };
  httpApp.set("trust proxy", env.TRUST_PROXY);
  /**
   * Helmet, menos as duas diretivas que presumem TLS.
   *
   * `upgrade-insecure-requests` e HSTS servidos em `http://` não protegem nada,
   * e a primeira chega a quebrar: manda o navegador reescrever subrecursos para
   * `https://`, onde não há servidor. Foi o defeito que deixou o painel sem CSS
   * nenhum — o Chromium abre exceção para `localhost` e ignora, o Safari não.
   *
   * O gate é o esquema do `API_URL`, e não `NODE_ENV`: numa instalação atrás de
   * TLS os dois voltam sozinhos, sem ninguém precisar lembrar de religá-los.
   */
  const servindoEmHttps = env.API_URL.startsWith("https://");
  app.use(
    helmet({
      hsts: servindoEmHttps,
      contentSecurityPolicy: {
        useDefaults: true,
        directives: servindoEmHttps ? {} : { upgradeInsecureRequests: null },
      },
    }),
  );
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });
  // O Socket.IO tem CORS próprio: `enableCors` acima não o alcança.
  app.useWebSocketAdapter(new CorsIoAdapter(app, env.CORS_ORIGINS));
  app.enableShutdownHooks();

  /**
   * Escuta só onde `BIND_HOST` mandar — `127.0.0.1` por padrão.
   *
   * Era `0.0.0.0` fixo, o que publicava a API inteira para a rede local. Sem
   * autenticação (ADR-004), isso entregava faturamento, pedidos e auditoria a
   * qualquer aparelho no mesmo Wi-Fi, com escrita junto.
   */
  await app.listen(env.API_PORT, env.BIND_HOST);
  app.get(Logger).log(`API ouvindo em ${env.API_URL} (interface ${env.BIND_HOST})`);
}

bootstrap().catch((error: unknown) => {
  if (error instanceof EnvValidationError) {
    console.error(`\n${error.message}\n\nConfira o .env contra o .env.example.\n`);
    process.exit(1);
  }
  console.error(error);
  process.exit(1);
});
