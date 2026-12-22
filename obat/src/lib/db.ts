import { neon } from "@neondatabase/serverless";
import { SCHEMA } from "./sql";

type Sql = ReturnType<typeof neon>;
let client: Sql | null = null;

function getClient(): Sql {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL belum diisi. Isi di Vercel > Settings > Environment Variables.");
  }
  if (!client) client = neon(url);
  return client;
}

let schemaReady: Promise<void> | null = null;

/** Membuat tabel bila belum ada (sekali per instance server). */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const c = getClient();
      for (const stmt of SCHEMA) {
        await c.query(stmt);
      }
    })().catch((err) => {
      schemaReady = null; // coba lagi pada permintaan berikutnya
      throw err;
    });
  }
  return schemaReady;
}

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  const rows = await getClient().query(text, params);
  return rows as unknown as T[];
}
