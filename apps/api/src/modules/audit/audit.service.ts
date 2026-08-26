import { Inject, Injectable, Logger } from "@nestjs/common";
import { currentCompanyId, currentRequestOrigin, type Database } from "@sld/infrastructure";
import { DATABASE } from "../database/database.module";

export type AuditEntry = {
  action: string;
  entity: string;
  entityId?: string;
  diff?: Readonly<Record<string, unknown>>;
  ip?: string;
  userAgent?: string;
};

/**
 * Histórico de alterações, append-only.
 *
 * Sem autor: não há usuários. Registra o que mudou, quando e de onde — que é o
 * que responde "o que eu mexi antes de isto quebrar".
 *
 * Nunca derruba a operação que o originou: perder um registro é ruim, falhar a
 * ação porque o registro falhou é pior. A falha vira log de erro.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async record(entry: AuditEntry): Promise<void> {
    // A origem vem do contexto da requisição: obrigar cada controller a
    // repassar ip e user agent garantiria que alguém esquecesse.
    const origin = currentRequestOrigin();

    const companyId = currentCompanyId();
    if (!companyId) {
      this.logger.warn(`Auditoria sem empresa no contexto: ${entry.action}`);
      return;
    }

    try {
      await this.db.auditLog.create({
        data: {
          companyId,
          action: entry.action,
          entity: entry.entity,
          entityId: entry.entityId ?? null,
          // O tipo Json do Prisma não aceita Record genérico; o dado já é serializável.
          diff: (entry.diff ?? undefined) as never,
          ip: entry.ip ?? origin?.ip ?? null,
          userAgent: entry.userAgent ?? origin?.userAgent ?? null,
        },
      });
    } catch (error) {
      this.logger.error(`Falha ao registrar auditoria: ${entry.action}`, error);
    }
  }
}
