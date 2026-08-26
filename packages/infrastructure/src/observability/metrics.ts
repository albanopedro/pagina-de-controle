import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

/**
 * Métricas do serviço, no formato que o Prometheus lê.
 *
 * O que está aqui responde às perguntas que aparecem quando algo vai mal:
 * a venda chegou? entrou na fila? o worker deu conta? quantas telas estão
 * conectadas? Log responde "o que aconteceu com esta venda"; métrica responde
 * "está acontecendo com muitas".
 *
 * Sem rótulo de empresa de propósito: cardinalidade cresce com o número de
 * clientes, e uma métrica por empresa derruba o Prometheus antes de ajudar
 * alguém. Investigação por empresa é trabalho do log, que tem `companyId`.
 */
export class ServiceMetrics {
  readonly registry = new Registry();

  /** Notificações recebidas, por canal e desfecho. */
  readonly webhooksReceived: Counter<"marketplace" | "outcome">;

  /** Vendas que atravessaram o pipeline inteiro. */
  readonly ordersIngested: Counter<"marketplace" | "result">;

  /** Do recebimento do webhook até o pedido gravado. */
  readonly ingestionDuration: Histogram<"marketplace">;

  /** Falhas de job após esgotar as tentativas — o que vai parar na DLQ. */
  readonly jobsFailed: Counter<"queue">;

  /** Conexões de tempo real vivas nesta réplica. */
  readonly socketConnections: Gauge<string>;

  constructor() {
    // Memória, CPU e event loop do processo: o básico para saber se o problema
    // é a aplicação ou a máquina.
    collectDefaultMetrics({ register: this.registry, prefix: "sld_" });

    this.webhooksReceived = new Counter({
      name: "sld_webhooks_received_total",
      help: "Notificações recebidas de marketplaces",
      labelNames: ["marketplace", "outcome"] as const,
      registers: [this.registry],
    });

    this.ordersIngested = new Counter({
      name: "sld_orders_ingested_total",
      help: "Pedidos que atravessaram a ingestão",
      labelNames: ["marketplace", "result"] as const,
      registers: [this.registry],
    });

    this.ingestionDuration = new Histogram({
      name: "sld_ingestion_duration_seconds",
      help: "Tempo do recebimento do webhook até o pedido gravado",
      labelNames: ["marketplace"] as const,
      // Faixas escolhidas pelo que importa: abaixo de 1s é imperceptível na TV,
      // acima de 5s alguém repara que a venda demorou a aparecer.
      buckets: [0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.registry],
    });

    this.jobsFailed = new Counter({
      name: "sld_jobs_failed_total",
      help: "Jobs que esgotaram as tentativas",
      labelNames: ["queue"] as const,
      registers: [this.registry],
    });

    this.socketConnections = new Gauge({
      name: "sld_socket_connections",
      help: "Conexões de tempo real abertas nesta réplica",
      registers: [this.registry],
    });
  }

  async scrape(): Promise<string> {
    return this.registry.metrics();
  }

  get contentType(): string {
    return this.registry.contentType;
  }
}
