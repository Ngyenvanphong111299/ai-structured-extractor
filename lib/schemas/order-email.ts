import { z } from "zod";

export const OrderLineItemSchema = z.object({
  sku: z.string().min(1).describe("Product SKU or item code"),
  name: z.string().min(1).describe("Product name or description"),
  quantity: z.number().positive().describe("Ordered quantity"),
  unitPrice: z.number().nonnegative().optional().describe("Unit price if stated"),
});

export const OrderEmailSchema = z.object({
  orderId: z.string().min(1).describe("Order or PO identifier"),
  orderDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be ISO date YYYY-MM-DD")
    .describe("Order date in YYYY-MM-DD"),
  customerName: z.string().min(1).describe("Buyer or customer name"),
  customerEmail: z
    .string()
    .email()
    .optional()
    .describe("Customer email if present"),
  shippingAddress: z
    .string()
    .min(1)
    .optional()
    .describe("Shipping address as a single string"),
  currency: z
    .string()
    .length(3)
    .describe("ISO 4217 currency code, e.g. USD"),
  lineItems: z
    .array(OrderLineItemSchema)
    .min(1)
    .describe("Ordered line items"),
  notes: z.string().optional().describe("Free-form notes or special instructions"),
});

export type OrderEmail = z.infer<typeof OrderEmailSchema>;
export type OrderLineItem = z.infer<typeof OrderLineItemSchema>;
