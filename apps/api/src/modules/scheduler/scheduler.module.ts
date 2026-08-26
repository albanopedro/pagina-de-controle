import { Module } from "@nestjs/common";
import { IngestionModule } from "../ingestion/ingestion.module";
import { SnapshotService } from "./snapshot.service";

@Module({
  imports: [IngestionModule],
  providers: [SnapshotService],
})
export class SchedulerModule {}
