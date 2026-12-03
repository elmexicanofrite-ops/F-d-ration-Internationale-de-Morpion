import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL);
const COLLECTIONS = new Set(["msgs", "follows", "games", "edits"]);
const ID_PATTERN = /^[^\/\s]{1,80}$/;
const MAX_BODY = 64 * 1024;

let ready;
const ensureTable = () =>
  (ready ||= sql`CREATE TABLE IF NOT EXISTS fim_docs (
    col text NOT NULL,
    id text NOT NULL,
    data jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (col, id)
  )`.catch((e) => {
    ready = undefined;
    throw e;
  }));

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export async function GET(request) {
  const url = new URL(request.url);
  const col = url.searchParams.get("col");
  if (!COLLECTIONS.has(col)) return json({ error: "Collection inconnue" }, 400);
  const lim = Math.min(Math.max(parseInt(url.searchParams.get("lim") || "500", 10) || 500, 1), 1000);
  const desc = url.searchParams.get("dir") === "desc";
  await ensureTable();
  const rows = desc
    ? await sql`SELECT id, data FROM fim_docs WHERE col = ${col}
        ORDER BY (data->>'t')::numeric DESC NULLS LAST LIMIT ${lim}`
    : await sql`SELECT id, data FROM fim_docs WHERE col = ${col}
        ORDER BY (data->>'t')::numeric ASC NULLS LAST LIMIT ${lim}`;
  return json({ docs: rows });
}

export async function POST(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "Données trop volumineuses" }, 413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "JSON invalide" }, 400);
  }
  const { op, col, id, data } = body || {};
  if (!COLLECTIONS.has(col)) return json({ error: "Collection inconnue" }, 400);
  if (op !== "add" && !ID_PATTERN.test(id || "")) return json({ error: "Identifiant invalide" }, 400);
  if ((op === "add" || op === "set" || op === "update") && !isPlainObject(data))
    return json({ error: "Données invalides" }, 400);

  await ensureTable();

  if (op === "add") {
    const newId = crypto.randomUUID().replace(/-/g, "").slice(0, 20);
    await sql`INSERT INTO fim_docs (col, id, data) VALUES (${col}, ${newId}, ${JSON.stringify(data)}::jsonb)`;
    return json({ id: newId });
  }
  if (op === "set") {
    await sql`INSERT INTO fim_docs (col, id, data) VALUES (${col}, ${id}, ${JSON.stringify(data)}::jsonb)
      ON CONFLICT (col, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
    return json({ id });
  }
  if (op === "update") {
    const rows = await sql`UPDATE fim_docs SET data = data || ${JSON.stringify(data)}::jsonb, updated_at = now()
      WHERE col = ${col} AND id = ${id} RETURNING id`;
    if (!rows.length) return json({ error: "Élément introuvable" }, 404);
    return json({ id });
  }
  if (op === "delete") {
    await sql`DELETE FROM fim_docs WHERE col = ${col} AND id = ${id}`;
    return json({ id });
  }
  return json({ error: "Opération inconnue" }, 400);
}
