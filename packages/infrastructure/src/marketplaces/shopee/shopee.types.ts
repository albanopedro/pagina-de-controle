import { z } from "zod";

/**
 * Formatos de resposta da Shopee Open Platform v2.
 *
 * Toda resposta traz `error` como string vazia quando deu certo — não há status
 * HTTP diferente de 200 para erro de negócio. Validar aqui é o que impede um
 * `{ error: "invalid_token" }` de virar pedido vazio silenciosamente.
 */
const envelope = {
  error: z.string().optional(),
  message: z.string().optional(),
  request_id: z.string().optional(),
};

export const shopeeTokenResponseSchema = z.object({
  ...envelope,
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  /** Segundos até expirar. A Shopee entrega 4 horas. */
  expire_in: z.number().optional(),
  /** Lojas autorizadas. Uma autorização pode cobrir mais de uma. */
  shop_id_list: z.array(z.number()).optional(),
  merchant_id_list: z.array(z.number()).optional(),
});

export type ShopeeTokenResponse = z.infer<typeof shopeeTokenResponseSchema>;

export const shopeeOrderListSchema = z.object({
  ...envelope,
  response: z
    .object({
      order_list: z.array(z.object({ order_sn: z.string() })).default([]),
      next_cursor: z.string().optional(),
      more: z.boolean().optional(),
    })
    .optional(),
});

const shopeeOrderItemSchema = z.object({
  item_id: z.number().optional(),
  item_name: z.string().default(""),
  item_sku: z.string().optional(),
  model_quantity_purchased: z.number().default(1),
  model_discounted_price: z.number().default(0),
  model_original_price: z.number().default(0),
});

export const shopeeOrderSchema = z.object({
  order_sn: z.string(),
  order_status: z.string(),
  currency: z.string().default("BRL"),
  total_amount: z.number().default(0),
  /** Epoch em **segundos**, não milissegundos. */
  create_time: z.number(),
  pay_time: z.number().optional(),
  buyer_user_id: z.number().optional(),
  buyer_username: z.string().optional(),
  item_list: z.array(shopeeOrderItemSchema).default([]),
});

export type ShopeeOrder = z.infer<typeof shopeeOrderSchema>;

export const shopeeOrderDetailSchema = z.object({
  ...envelope,
  response: z.object({ order_list: z.array(shopeeOrderSchema).default([]) }).optional(),
});

export const shopeeItemListSchema = z.object({
  ...envelope,
  response: z
    .object({
      item: z.array(z.object({ item_id: z.number() })).default([]),
      next_offset: z.number().optional(),
      has_next_page: z.boolean().optional(),
    })
    .optional(),
});

const shopeeItemModelSchema = z.object({
  price_info: z.array(z.object({ current_price: z.number().optional() })).default([]),
  stock_info_v2: z
    .object({
      summary_info: z.object({ total_available_stock: z.number().default(0) }).optional(),
    })
    .optional(),
});

export const shopeeItemBaseInfoSchema = z.object({
  ...envelope,
  response: z
    .object({
      item_list: z
        .array(
          z.object({
            item_id: z.number(),
            item_name: z.string().default(""),
            item_sku: z.string().optional(),
            category_id: z.number().optional(),
            item_status: z.string().optional(),
            image: z.object({ image_url_list: z.array(z.string()).default([]) }).optional(),
            price_info: z.array(z.object({ current_price: z.number().optional() })).default([]),
            stock_info_v2: shopeeItemModelSchema.shape.stock_info_v2,
          }),
        )
        .default([]),
    })
    .optional(),
});

/**
 * Push da Shopee.
 *
 * `code` identifica o tipo: 3 é atualização de status de pedido, que é o único
 * que interessa para faturamento.
 */
export const shopeePushSchema = z.object({
  code: z.number(),
  shop_id: z.number().optional(),
  timestamp: z.number().optional(),
  data: z
    .object({
      ordersn: z.string().optional(),
      status: z.string().optional(),
    })
    .optional(),
});

export const SHOPEE_ORDER_PUSH_CODE = 3;
