/**
 * Catálogo do simulador.
 *
 * Produtos com nome, faixa de preço e peso plausíveis de um vendedor real de
 * ferragens — dado sintético uniforme produziria gráficos e rankings que não
 * parecem nada com o que o cliente vê, e esconderia problemas de layout.
 */
export type CatalogEntry = {
  externalId: string;
  sku: string;
  title: string;
  category: string;
  /** Preço em centavos. */
  priceCents: number;
  stock: number;
  /** Peso relativo na escolha: produto popular vende mais. */
  weight: number;
};

export const FAKE_CATALOG: readonly CatalogEntry[] = [
  {
    externalId: "FAKE-1001",
    sku: "TRV-AZ-12",
    title: "Trava Azul Engate Rápido 1/2 Polegada",
    category: "Conexões",
    priceCents: 1_800,
    stock: 20,
    weight: 10,
  },
  {
    externalId: "FAKE-1002",
    sku: "SUP-POS-01",
    title: "Suporte Para Maquininha Pos Card",
    category: "Acessórios",
    priceCents: 3_500,
    stock: 35,
    weight: 7,
  },
  {
    externalId: "FAKE-1003",
    sku: "KIT-PRS-10",
    title: "Kit 10 Presilhas Trava Mangueira",
    category: "Conexões",
    priceCents: 1_700,
    stock: 539,
    weight: 8,
  },
  {
    externalId: "FAKE-1004",
    sku: "TMP-ESC-10",
    title: "10 Tampas Da Escova De Carvão",
    category: "Peças",
    priceCents: 2_500,
    stock: 14,
    weight: 4,
  },
  {
    externalId: "FAKE-1005",
    sku: "TRV-AZ-34",
    title: "Trava Azul Engate Rápido 3/4 Polegada",
    category: "Conexões",
    priceCents: 2_400,
    stock: 22,
    weight: 6,
  },
  {
    externalId: "FAKE-1006",
    sku: "ABR-INX-50",
    title: "Abraçadeira Inox 50mm Rosca Sem Fim",
    category: "Fixação",
    priceCents: 890,
    stock: 0,
    weight: 5,
  },
  {
    externalId: "FAKE-1007",
    sku: "MNG-CRS-15",
    title: "Mangueira Cristal 1/2 Polegada 15 Metros",
    category: "Mangueiras",
    priceCents: 6_990,
    stock: 8,
    weight: 3,
  },
  {
    externalId: "FAKE-1008",
    sku: "VLV-ESF-34",
    title: "Válvula Esfera 3/4 Polegada Metal",
    category: "Conexões",
    priceCents: 4_250,
    stock: 61,
    weight: 4,
  },
];
