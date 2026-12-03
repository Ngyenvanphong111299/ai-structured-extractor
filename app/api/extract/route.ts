import { NextRequest, NextResponse } from "next/server";
import { isSchemaId, type SchemaId } from "@/lib/schemas";
import { extractStructured } from "@/lib/extract/pipeline";
import { extractTextFromBuffer } from "@/lib/utils/text";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";

    let schemaId: string | null = null;
    let text = "";
    let mode: "mock" | "minimax" | "gemini" | "auto" | undefined;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      schemaId = String(form.get("schemaId") || "");
      const modeVal = form.get("mode");
      if (modeVal) mode = String(modeVal) as typeof mode;

      const pasted = form.get("text");
      if (typeof pasted === "string" && pasted.trim()) {
        text = pasted;
      }

      const file = form.get("file");
      if (file && typeof file !== "string") {
        const blob = file as File;
        const buffer = Buffer.from(await blob.arrayBuffer());
        const fileText = await extractTextFromBuffer(
          buffer,
          blob.name,
          blob.type,
        );
        text = text ? `${text}\n\n${fileText}` : fileText;
      }
    } else {
      const body = await req.json();
      schemaId = body.schemaId;
      text = body.text || "";
      mode = body.mode;
    }

    if (!schemaId || !isSchemaId(schemaId)) {
      return NextResponse.json(
        { error: "Invalid schemaId. Use: order-email | invoice | product-row" },
        { status: 400 },
      );
    }

    if (!text.trim()) {
      return NextResponse.json(
        { error: "Provide text or upload a file" },
        { status: 400 },
      );
    }

    const result = await extractStructured({
      schemaId: schemaId as SchemaId,
      text,
      mode,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Extraction failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
