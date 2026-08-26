import { Global, Module } from "@nestjs/common";
import { HealthController } from "./health.controller";
import { HealthRegistry } from "./health.registry";

/**
 * Global porque qualquer módulo de infraestrutura precisa registrar sua
 * verificação de readiness sem criar dependência circular com o controller.
 */
@Global()
@Module({
  controllers: [HealthController],
  providers: [HealthRegistry],
  exports: [HealthRegistry],
})
export class HealthModule {}
