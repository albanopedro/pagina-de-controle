import { InvariantViolationError } from "../errors/domain-error";
import type { MarketplaceId } from "../value-objects/marketplace-id";
import type { Money } from "../value-objects/money";

export type ProductProps = {
  marketplaceId: MarketplaceId;
  externalId: string;
  title: string;
  price: Money;
  stock: number;
  sku?: string;
  category?: string;
  imageUrl?: string;
};

/** Anúncio sincronizado de um marketplace. Alimenta ranking e alerta de estoque. */
export class Product {
  private constructor(private readonly props: ProductProps) {}

  static create(props: ProductProps): Product {
    if (props.externalId.trim().length === 0) {
      throw new InvariantViolationError("Produto exige identificador do marketplace");
    }
    if (!Number.isInteger(props.stock) || props.stock < 0) {
      throw new InvariantViolationError("Estoque precisa ser inteiro não negativo", {
        externalId: props.externalId,
        stock: props.stock,
      });
    }

    return new Product(props);
  }

  get marketplaceId(): MarketplaceId {
    return this.props.marketplaceId;
  }

  get externalId(): string {
    return this.props.externalId;
  }

  get title(): string {
    return this.props.title;
  }

  get price(): Money {
    return this.props.price;
  }

  get stock(): number {
    return this.props.stock;
  }

  get sku(): string | undefined {
    return this.props.sku;
  }

  get category(): string | undefined {
    return this.props.category;
  }

  get imageUrl(): string | undefined {
    return this.props.imageUrl;
  }

  get isOutOfStock(): boolean {
    return this.props.stock === 0;
  }
}
