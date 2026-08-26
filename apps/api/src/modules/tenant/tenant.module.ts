import { Global, Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { CurrentCompany, type Database } from "@sld/infrastructure";
import { DATABASE } from "../database/database.module";
import { TenantInterceptor } from "./tenant.interceptor";
import { CURRENT_COMPANY } from "./tenant.tokens";

/**
 * Contexto de empresa da instalação.
 *
 * Substituiu o módulo de autenticação: não há login, sessão nem papéis. Sobrou
 * a única coisa que ainda importa em toda requisição — saber a qual empresa os
 * dados pertencem, para a extensão do Prisma e o RLS funcionarem.
 */
@Global()
@Module({
  providers: [
    {
      provide: CURRENT_COMPANY,
      inject: [DATABASE],
      useFactory: (db: Database) => new CurrentCompany(db),
    },
    { provide: APP_INTERCEPTOR, useClass: TenantInterceptor },
  ],
  exports: [CURRENT_COMPANY],
})
export class TenantModule {}
