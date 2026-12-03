/**
 * Extract text content from uploaded files (txt / csv / pdf).
 */
export async function extractTextFromBuffer(
  buffer: Buffer,
  filename: string,
  mimeType?: string,
): Promise<string> {
  const lower = filename.toLowerCase();
  const isPdf =
    lower.endsWith(".pdf") ||
    mimeType === "application/pdf";

  if (isPdf) {
    // Dynamic import keeps pdf-parse out of client bundles
    const pdfParse = (await import("pdf-parse")).default;
    const data = await pdfParse(buffer);
    return data.text ?? "";
  }

  return buffer.toString("utf-8");
}

export function sniffSchemaFromFilename(filename: string): string | null {
  const lower = filename.toLowerCase();
  if (lower.includes("invoice")) return "invoice";
  if (lower.includes("order") || lower.includes("po-") || lower.includes("purchase"))
    return "order-email";
  if (lower.includes("product") || lower.endsWith(".csv")) return "product-row";
  return null;
}
