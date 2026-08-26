import { z } from "zod";

/**
 * Formato da API do Mercado Livre, validado na fronteira.
 *
 * Os schemas são deliberadamente tolerantes: campos que não usamos ficam de
 * fora e mudanças aditivas do marketplace não quebram a ingestão. O que é
 * exigido é só aquilo sem o que a venda não pode ser registrada.
 */

export const mlTokenResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.string().optional(),
  expires_in: z.number(),
  scope: z.string().optional(),
  user_id: z.union([z.number(), z.string()]),
  /** O refresh token do ML é **de uso único** — cada refresh devolve um novo. */
  refresh_token: z.string().optional(),
});

export type MlTokenResponse = z.infer<typeof mlTokenResponseSchema>;

export const mlNotificationSchema = z.object({
  _id: z.string().optional(),
  resource: z.string(),
  user_id: z.union([z.number(), z.string()]),
  topic: z.string(),
  application_id: z.union([z.number(), z.string()]).optional(),
  attempts: z.number().optional(),
  sent: z.string().optional(),
});

export type MlNotification = z.infer<typeof mlNotificationSchema>;

const mlOrderItemSchema = z.object({
  item: z.object({
    id: z.string().optional(),
    title: z.string().optional(),
    seller_sku: z.string().nullish(),
    category_id: z.string().nullish(),
  }),
  quantity: z.number(),
  unit_price: z.number(),
  /** Comissão do marketplace, por item. */
  sale_fee: z.number().nullish(),
});

export const mlOrderSchema = z.object({
  id: z.union([z.number(), z.string()]),
  status: z.string(),
  date_created: z.string(),
  date_closed: z.string().nullish(),
  total_amount: z.number(),
  currency_id: z.string().optional(),
  order_items: z.array(mlOrderItemSchema),
  buyer: z.object({ id: z.union([z.number(), z.string()]).optional() }).nullish(),
  shipping: z.object({ cost: z.number().nullish() }).nullish(),
});

export type MlOrder = z.infer<typeof mlOrderSchema>;

export const mlOrderSearchSchema = z.object({
  results: z.array(mlOrderSchema),
  paging: z.object({ total: z.number(), offset: z.number(), limit: z.number() }).optional(),
});

export const mlItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  price: z.number(),
  available_quantity: z.number(),
  status: z.string().optional(),
  seller_custom_field: z.string().nullish(),
  category_id: z.string().nullish(),
  thumbnail: z.string().nullish(),
});

export const mlItemsResponseSchema = z.array(
  z.object({ code: z.number(), body: mlItemSchema.partial().passthrough() }),
);

export const mlUserItemsSearchSchema = z.object({
  results: z.array(z.string()),
  paging: z.object({ total: z.number() }).optional(),
});
