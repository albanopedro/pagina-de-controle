/** Rótulos e tons dos status de pedido. O enum do banco não é texto de interface. */
export const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING: "Pendente",
  PAID: "Pago",
  SHIPPED: "Enviado",
  DELIVERED: "Entregue",
  CANCELLED: "Cancelado",
  REFUNDED: "Devolvido",
};

export const ORDER_STATUS_TONE: Record<string, string> = {
  PENDING: "text-warning",
  PAID: "text-positive",
  SHIPPED: "text-content-primary",
  DELIVERED: "text-positive",
  CANCELLED: "text-content-tertiary",
  REFUNDED: "text-negative",
};
