-- AlterTable
ALTER TABLE "metric_snapshots" ADD COLUMN     "avgTimeBetweenSalesMs" INTEGER,
ADD COLUMN     "topCategories" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "topProducts" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "category" TEXT;

-- CreateIndex
CREATE INDEX "order_items_companyId_category_idx" ON "order_items"("companyId", "category");
