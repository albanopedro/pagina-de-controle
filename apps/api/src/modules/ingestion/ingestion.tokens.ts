/** Tokens de injeção dos adapters de ingestão. */
export const METRICS_STORE = "METRICS_STORE";
export const EVENT_PUBLISHER = "EVENT_PUBLISHER";
export const INGEST_ORDER = "INGEST_ORDER";
export const ORDER_QUEUE = "ORDER_QUEUE";
export const CONNECTION_REPOSITORY = "CONNECTION_REPOSITORY";
export const CONNECTION_WRITER = "CONNECTION_WRITER";
export const TOKEN_VAULT = "TOKEN_VAULT";
export const REFRESH_TOKENS = "REFRESH_TOKENS";
export const GOAL_REPOSITORY = "GOAL_REPOSITORY";
export const SNAPSHOT_REPOSITORY = "SNAPSHOT_REPOSITORY";
export const PRODUCT_REPOSITORY = "PRODUCT_REPOSITORY";
export const SYNC_PRODUCTS = "SYNC_PRODUCTS";
export const CREDENTIAL_REPOSITORY = "CREDENTIAL_REPOSITORY";
export const PROVIDER_FACTORY = "PROVIDER_FACTORY";

/** Nome da fila no Redis. O BullMQ recusa `:` no nome — usa o caractere
 *  internamente para compor as próprias chaves. */
export const ORDER_QUEUE_NAME = "orders-ingest";
