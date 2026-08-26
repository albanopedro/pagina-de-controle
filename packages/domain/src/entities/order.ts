import { InvariantViolationError } from "../errors/domain-error";
import type { MarketplaceId } from "../value-objects/marketplace-id";
import { Money } from "../value-objects/money";

export const ORDER_STATUSES = [
  "PENDING",
  "PAID",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
  "REFUNDED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * Faturamento é dinheiro confirmado.
 *
 * `PENDING` fica de fora junto com cancelado e devolvido. No Mercado Livre esse
 * status cobre `confirmed` e `payment_in_process` — o comprador fechou o pedido
 * mas o pagamento não entrou, e uma parte nunca entra. Contá-los superestimaria
 * o dia de forma sistemática, logo abaixo de uma meta que o gestor usa para
 * decidir. Quando o pagamento cair, a notificação seguinte soma a venda.
 */
const NON_REVENUE: ReadonlySet<OrderStatus> = new Set<OrderStatus>([
  "PENDING",
  "CANCELLED",
  "REFUNDED",
]);

/**
 * Mesma regra, aplicável a um status solto.
 *
 * Necessário para calcular o efeito de uma *mudança* de status nas métricas,
 * quando só se conhece o status anterior — não o pedido anterior inteiro.
 */
export function statusCountsAsRevenue(status: OrderStatus): boolean {
  return !NON_REVENUE.has(status);
}

export type OrderItemProps = {
  sku?: string;
  title: string;
  quantity: number;
  unitPrice: Money;
  externalProductId?: string;
  /** Categoria no marketplace. Base do ranking por categoria. */
  category?: string;
};

export class OrderItem {
  private constructor(
    readonly title: string,
    readonly quantity: number,
    readonly unitPrice: Money,
    readonly sku: string | undefined,
    readonly externalProductId: string | undefined,
    readonly category: string | undefined,
  ) {}

  static create(props: OrderItemProps): OrderItem {
    if (!Number.isInteger(props.quantity) || props.quantity <= 0) {
      throw new InvariantViolationError("Item de pedido exige quantidade inteira positiva", {
        quantity: props.quantity,
      });
    }
    if (props.title.trim().length === 0) {
      throw new InvariantViolationError("Item de pedido exige título");
    }

    return new OrderItem(
      props.title,
      props.quantity,
      props.unitPrice,
      props.sku,
      props.externalProductId,
      props.category,
    );
  }

  get totalPrice(): Money {
    return this.unitPrice.times(this.quantity);
  }
}

export type OrderProps = {
  marketplaceId: MarketplaceId;
  externalId: string;
  status: OrderStatus;
  grossAmount: Money;
  feeAmount?: Money;
  shippingAmount?: Money;
  placedAt: Date;
  paidAt?: Date;
  items: OrderItem[];
  customerExternalId?: string;
};

/**
 * Pedido normalizado, já livre do formato de qualquer marketplace.
 *
 * A partir daqui o sistema não sabe se a venda veio do Mercado Livre, da Shopee
 * ou do simulador — é o que permite somar canais diferentes na mesma métrica.
 */
export class Order {
  private constructor(
    private readonly props: Required<Omit<OrderProps, "paidAt" | "customerExternalId">> &
      Pick<OrderProps, "paidAt" | "customerExternalId">,
  ) {}

  static create(props: OrderProps): Order {
    if (props.externalId.trim().length === 0) {
      throw new InvariantViolationError("Pedido exige identificador do marketplace");
    }
    if (props.items.length === 0) {
      throw new InvariantViolationError("Pedido exige ao menos um item", {
        externalId: props.externalId,
      });
    }
    if (Number.isNaN(props.placedAt.getTime())) {
      throw new InvariantViolationError("Pedido exige data válida", {
        externalId: props.externalId,
      });
    }

    const currency = props.grossAmount.currency;

    return new Order({
      ...props,
      feeAmount: props.feeAmount ?? Money.zero(currency),
      shippingAmount: props.shippingAmount ?? Money.zero(currency),
    });
  }

  get marketplaceId(): MarketplaceId {
    return this.props.marketplaceId;
  }

  get externalId(): string {
    return this.props.externalId;
  }

  get status(): OrderStatus {
    return this.props.status;
  }

  get grossAmount(): Money {
    return this.props.grossAmount;
  }

  get feeAmount(): Money {
    return this.props.feeAmount;
  }

  get shippingAmount(): Money {
    return this.props.shippingAmount;
  }

  get placedAt(): Date {
    return this.props.placedAt;
  }

  get paidAt(): Date | undefined {
    return this.props.paidAt;
  }

  get customerExternalId(): string | undefined {
    return this.props.customerExternalId;
  }

  get items(): readonly OrderItem[] {
    return this.props.items;
  }

  /** O que sobra para o vendedor: bruto menos comissão do marketplace. */
  get netAmount(): Money {
    return this.grossAmount.minus(this.feeAmount);
  }

  get unitCount(): number {
    return this.props.items.reduce((total, item) => total + item.quantity, 0);
  }

  /**
   * Pedido cancelado ou devolvido não entra no faturamento.
   *
   * Estar aqui, e não na consulta, é o que impede que uma tela conte cancelado
   * e outra não.
   */
  get countsAsRevenue(): boolean {
    return !NON_REVENUE.has(this.status);
  }

  get revenue(): Money {
    return this.countsAsRevenue ? this.grossAmount : Money.zero(this.grossAmount.currency);
  }
}
