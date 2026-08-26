import { Module } from "@nestjs/common";
import { IngestionModule } from "../ingestion/ingestion.module";
import { OrdersController } from "./orders.controller";
import { ProductsController } from "./products.controller";

@Module({
  imports: [IngestionModule],
  controllers: [OrdersController, ProductsController],
})
export class CatalogModule {}
