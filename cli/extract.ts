#!/usr/bin/env node
/**
 * Batch CLI: process a folder of text/csv/pdf files into validated JSON.
 *
 * Usage:
 *   npx tsx cli/extract.ts --input ./samples --schema invoice --out ./output
 *   npx tsx cli/extract.ts --input ./samples --schema auto --mode mock
 */
import fs from "fs/promises";
import path from "path";
import { isSchemaId, type SchemaId } from "../lib/schemas";
import { extractStructured } from "../lib/extract/pipeline";
import { extractTextFromBuffer, sniffSchemaFromFilename } from "../lib/utils/text";

interface Args {
  input: string;
  out: string;
  schema: SchemaId | "auto";
  mode: "auto" | "mock" | "minimax" | "gemini";
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const entries = await fs.readdir(args.input);
  const files = entries.filter((f) =>
    /\.(txt|csv|pdf|eml|md)$/i.test(f),
  );

  if (!files.length) {
    console.error(`No supported files in ${args.input}`);
    process.exit(1);
  }

  await fs.mkdir(args.out, { recursive: true });

  let ok = 0;
  let fail = 0;

  for (const file of files) {
    const full = path.join(args.input, file);
    const buffer = await fs.readFile(full);
    const text = await extractTextFromBuffer(buffer, file);

    let schemaId: SchemaId;
    if (args.schema === "auto") {
      const sniffed = sniffSchemaFromFilename(file);
      if (!sniffed || !isSchemaId(sniffed)) {
        console.warn(`SKIP ${file}: could not sniff schema (use --schema)`);
        fail++;
        continue;
      }
      schemaId = sniffed;
    } else {
      schemaId = args.schema;
    }

    const result = await extractStructured({
      schemaId,
      text,
      mode: args.mode,
    });

    const outName = file.replace(/\.[^.]+$/, "") + ".json";
    const outPath = path.join(args.out, outName);
    await fs.writeFile(
      outPath,
      JSON.stringify(
        {
          source: file,
          ...result,
        },
        null,
        2,
      ),
    );

    const status = result.ok ? "OK" : "FAIL";
    if (result.ok) ok++;
    else fail++;
    console.log(
      `${status}\t${file}\t${schemaId}\t${result.mode}\tfixes=${result.fieldFixes.length}\tretries=${result.retries.length}`,
    );
  }

  console.log(`\nDone: ${ok} ok, ${fail} failed → ${args.out}`);
  process.exit(fail ? 1 : 0);
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    input: "",
    out: "./output",
    schema: "auto",
    mode: "auto",
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === "--input" && next) {
      args.input = next;
      i++;
    } else if (a === "--out" && next) {
      args.out = next;
      i++;
    } else if (a === "--schema" && next) {
      if (next !== "auto" && !isSchemaId(next)) {
        throw new Error(`Invalid schema: ${next}`);
      }
      args.schema = next as Args["schema"];
      i++;
    } else if (a === "--mode" && next) {
      if (!["auto", "mock", "minimax", "gemini"].includes(next)) {
        throw new Error(`Invalid mode: ${next}`);
      }
      args.mode = next as Args["mode"];
      i++;
    } else if (a === "--help" || a === "-h") {
      printHelp();
      process.exit(0);
    }
  }

  if (!args.input) {
    printHelp();
    process.exit(1);
  }
  return args;
}

function printHelp() {
  console.log(`Usage: npx tsx cli/extract.ts --input <dir> [options]

Options:
  --input <dir>     Folder of .txt / .csv / .pdf files (required)
  --out <dir>       Output folder (default: ./output)
  --schema <id>     order-email | invoice | product-row | auto
  --mode <mode>     auto | mock | minimax | gemini
`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
