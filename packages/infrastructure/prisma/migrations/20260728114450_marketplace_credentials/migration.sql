-- CreateTable
CREATE TABLE "marketplace_credentials" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "marketplaceId" "MarketplaceId" NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientSecretCiphertext" TEXT NOT NULL,
    "clientSecretIv" TEXT NOT NULL,
    "clientSecretAuthTag" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketplace_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "marketplace_credentials_companyId_marketplaceId_key" ON "marketplace_credentials"("companyId", "marketplaceId");

-- AddForeignKey
ALTER TABLE "marketplace_credentials" ADD CONSTRAINT "marketplace_credentials_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
