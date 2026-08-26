import { z } from "zod";

/**
 * Trabalho de ingestão.
 *
 * Duas formas porque os marketplaces se dividem em dois grupos: os que mandam o
 * pedido no webhook e os que mandam só a referência, obrigando uma chamada de
 * volta à API deles.
 */
export const ingestJobSchema = z.object({
  connectionId: z.string().min(1),
  externalOrderId: z.string().min(1),
  webhookEventId: z.string().optional(),
  /** Correlaciona o job com o webhook que o originou. */
  traceId: z.string().optional(),
  /** Quando o webhook chegou, para medir a latência ponta a ponta. */
  receivedAt: z.number().optional(),
});

export type IngestJob = z.infer<typeof ingestJobSchema>;
