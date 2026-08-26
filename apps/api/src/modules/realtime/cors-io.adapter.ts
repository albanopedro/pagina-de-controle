import { IoAdapter } from "@nestjs/platform-socket.io";
import type { INestApplicationContext } from "@nestjs/common";
import type { ServerOptions } from "socket.io";

/**
 * Aplica a lista de origens ao servidor Socket.IO.
 *
 * `app.enableCors()` configura o middleware HTTP do Express e **não** alcança o
 * Socket.IO, que mantém a própria opção. Sem isto, só o transporte `websocket`
 * conectava — ele não passa por preflight —, enquanto o `polling` ficava
 * anunciado e inutilizável. É o fallback de quem está atrás de proxy que
 * bloqueia WebSocket, exatamente o cenário de uma TV instalada no cliente.
 *
 * Vive num adapter, e não nas opções do `@WebSocketGateway`, porque o decorator
 * é avaliado na carga do módulo — antes de `loadRootEnv()`. Aqui o ambiente já
 * está validado, e a lista sai da mesma variável que o CORS do HTTP.
 */
export class CorsIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly origins: string[],
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions): unknown {
    return super.createIOServer(port, {
      ...options,
      cors: { origin: this.origins, credentials: true },
    });
  }
}
