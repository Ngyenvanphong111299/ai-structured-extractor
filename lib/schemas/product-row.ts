import { z } from "zod";

export const ProductRowSchema = z.object({
  sku: z.string().min(1).describe("Product SKU"),
  title: z.string().min(1).describe("Product title / name"),
  price: z.number().nonnegative().describe("Selling price as a number"),
  currency: z
    .string()
    .length(3)
    .describe("ISO 4217 currency code"),
  stock: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe("Available stock quantity"),
  category: z.string().optional().describe("Category or collection"),
  brand: z.string().optional().describe("Brand name"),
  weightKg: z.number().nonnegative().optional().describe("Weight in kilograms"),
  tags: z.array(z.string()).optional().describe("Product tags"),
  active: z.boolean().optional().describe("Whether the product is active for sale"),
});

export type ProductRow = z.infer<typeof ProductRowSchema>;
