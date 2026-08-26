import { Logger } from "@nestjs/common";
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { companyRoom, REALTIME_EVENT } from "@sld/contracts/realtime";
import type { Server, Socket } from "socket.io";
import type { ServiceMetrics } from "@sld/infrastructure";
import { Inject } from "@nestjs/common";
import type { CurrentCompany } from "@sld/infrastructure";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";
import { SERVICE_METRICS } from "../observability/observability.tokens";
import { MetricsReader } from "./metrics.reader";

/**
 * Gateway de tempo real.
 *
 * Toda conexão entra na sala da empresa da instalação. Não há token no
 * handshake: não existe login nem token de dispositivo, e a tela roda no mesmo
 * computador, numa rede local. A sala continua existindo porque é ela que o
 * worker usa para publicar — um evento por empresa, não por cliente.
 *
 * **O CORS não vem daqui.** `app.enableCors()` configura o middleware HTTP do
 * Express e não alcança o servidor Socket.IO, que tem opção separada — enquanto
 * o comentário anterior dizia o contrário, só o transporte `websocket`
 * funcionava, porque ele não passa por preflight. O `polling`, que é o fallback
 * quando um proxy corporativo bloqueia WebSocket, era anunciado e
 * silenciosamente inutilizável.
 *
 * Quem define a lista é o `CorsIoAdapter`, em `main.ts`: o decorator é avaliado
 * na carga do módulo, **antes** de `loadRootEnv()` rodar, então ler o ambiente
 * validado aqui daria valor incompleto em desenvolvimento.
 */
@WebSocketGateway({ path: "/socket.io", transports: ["websocket", "polling"] })
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly metrics: MetricsReader,
    @Inject(SERVICE_METRICS) private readonly telemetry: ServiceMetrics,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const companyId = await this.company.id();

    await client.join(companyRoom(companyId));
    client.data["companyId"] = companyId;

    // Estado completo já na conexão: a tela nunca começa vazia, e uma TV que
    // reconectou depois de um deploy volta com o número certo em vez de esperar
    // a próxima venda.
    client.emit(REALTIME_EVENT.MetricsTick, await this.metrics.readDashboard(companyId));

    this.telemetry.socketConnections.inc();
    this.logger.debug(`socket ${client.id} entrou em ${companyId}`);
  }

  handleDisconnect(client: Socket): void {
    // Só decrementa quem chegou a entrar numa sala: conexão recusada no
    // handshake nunca incrementou, e descontá-la levaria o medidor a negativo.
    if (typeof client.data["companyId"] === "string") this.telemetry.socketConnections.dec();
    this.logger.debug(`socket ${client.id} saiu`);
  }

  /** Entrega um evento já pronto a todos os clientes de uma empresa. */
  broadcast(companyId: string, type: string, payload: unknown): void {
    this.server.to(companyRoom(companyId)).emit(type, payload);
  }

  /**
   * Empresas com pelo menos um cliente conectado nesta réplica.
   *
   * O tick de reconciliação usa isto para não gastar leitura com empresa que
   * ninguém está olhando.
   */
  connectedCompanies(): string[] {
    const companies = new Set<string>();

    for (const socket of this.server.sockets.sockets.values()) {
      const companyId = socket.data["companyId"];
      if (typeof companyId === "string") companies.add(companyId);
    }

    return [...companies];
  }
}
