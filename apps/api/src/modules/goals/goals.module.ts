import { Module } from "@nestjs/common";
import { IngestionModule } from "../ingestion/ingestion.module";
import { GoalsController } from "./goals.controller";

@Module({
  // GOAL_REPOSITORY, para ler a meta vigente pelo mesmo caminho que o
  // Monitor/TV usam, em vez de o controller consultar o Prisma sozinho.
  imports: [IngestionModule],
  controllers: [GoalsController],
})
export class GoalsModule {}
