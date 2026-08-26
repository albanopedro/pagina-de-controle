import { Global, Module } from "@nestjs/common";
import { API_ENV, loadApiEnv } from "./env";

/**
 * Global de propósito: todo módulo lê ambiente, e nenhum deve tocar em
 * `process.env` diretamente — só o objeto validado atravessa a aplicação.
 */
@Global()
@Module({
  providers: [{ provide: API_ENV, useFactory: loadApiEnv }],
  exports: [API_ENV],
})
export class EnvModule {}
