import { Inject, Injectable } from "@nestjs/common";
import type { ConnectionRepository, MarketplaceConnection } from "@sld/application";
import { CONNECTION_REPOSITORY } from "../ingestion/ingestion.tokens";

/** Fachada de leitura, para o backfill não depender da implementação Prisma. */
@Injectable()
export class ConnectionReader {
  constructor(@Inject(CONNECTION_REPOSITORY) private readonly connections: ConnectionRepository) {}

  async findById(connectionId: string): Promise<MarketplaceConnection | undefined> {
    return this.connections.findById(connectionId);
  }
}
