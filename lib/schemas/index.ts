import { z } from "zod";
import { OrderEmailSchema, type OrderEmail } from "./order-email";
import { InvoiceSchema, type Invoice } from "./invoice";
import { ProductRowSchema, type ProductRow } from "./product-row";

export type SchemaId = "order-email" | "invoice" | "product-row";

export const SCHEMA_IDS: SchemaId[] = ["order-email", "invoice", "product-row"];

export const SCHEMAS = {
  "order-email": OrderEmailSchema,
  invoice: InvoiceSchema,
  "product-row": ProductRowSchema,
} as const;

export type ExtractedData = OrderEmail | Invoice | ProductRow;

export function getSchema(id: SchemaId): z.ZodTypeAny {
  return SCHEMAS[id];
}

export function isSchemaId(value: string): value is SchemaId {
  return SCHEMA_IDS.includes(value as SchemaId);
}

export {
  OrderEmailSchema,
  InvoiceSchema,
  ProductRowSchema,
};
export type { OrderEmail, Invoice, ProductRow };
