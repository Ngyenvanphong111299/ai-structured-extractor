import { z } from "zod";

export const InvoiceLineItemSchema = z.object({
  description: z.string().min(1).describe("Line item description"),
  quantity: z.number().positive().describe("Quantity"),
  unitPrice: z.number().nonnegative().describe("Unit price"),
  amount: z.number().nonnegative().describe("Line total (quantity * unitPrice)"),
});

export const InvoiceSchema = z.object({
  invoiceNumber: z.string().min(1).describe("Invoice number"),
  invoiceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be ISO date YYYY-MM-DD")
    .describe("Invoice date in YYYY-MM-DD"),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be ISO date YYYY-MM-DD")
    .optional()
    .describe("Due date in YYYY-MM-DD if present"),
  vendorName: z.string().min(1).describe("Supplier / vendor name"),
  vendorEmail: z.string().email().optional().describe("Vendor email if present"),
  billTo: z.string().min(1).optional().describe("Bill-to party name or address"),
  currency: z
    .string()
    .length(3)
    .describe("ISO 4217 currency code, e.g. USD"),
  lineItems: z
    .array(InvoiceLineItemSchema)
    .min(1)
    .describe("Invoice line items"),
  subtotal: z.number().nonnegative().optional().describe("Subtotal before tax"),
  tax: z.number().nonnegative().optional().describe("Tax amount"),
  total: z.number().nonnegative().describe("Grand total"),
});

export type Invoice = z.infer<typeof InvoiceSchema>;
export type InvoiceLineItem = z.infer<typeof InvoiceLineItemSchema>;
