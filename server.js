// SmartBasket AI - Databricks bridge (server-side; never expose token to browser)
const http = require("node:http");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.DATABRICKS_SERVER_HOSTNAME;
const HTTP_PATH = process.env.DATABRICKS_HTTP_PATH;
const TOKEN = process.env.DATABRICKS_TOKEN;
const CATALOG = process.env.DATABRICKS_CATALOG || "main";
const SCHEMA = process.env.DATABRICKS_SCHEMA || "smartbasket";
const TABLE = "sales_history";

const ident = (s) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(s || "")) throw new Error("Nombre de catálogo/esquema no válido.");
  return "`" + s + "`";
};
const fqTable = () => `${ident(CATALOG)}.${ident(SCHEMA)}.${ident(TABLE)}`;
const str = (v) => "'" + String(v ?? "").replace(/\\/g, "\\\\").replace(/'/g, "''") + "'";
const num = (v) => Number.isFinite(Number(v)) ? String(Number(v)) : "0";

function configError() {
  if (!HOST || !HTTP_PATH || !TOKEN) return "Falta configurar DATABRICKS_SERVER_HOSTNAME, DATABRICKS_HTTP_PATH y DATABRICKS_TOKEN en el archivo .env.";
  return null;
}
async function statement(sql) {
  const err = configError(); if (err) throw new Error(err);
  const base = `https://${HOST}`;
  const res = await fetch(`${base}/api/2.0/sql/statements`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ statement: sql, warehouse_id: process.env.DATABRICKS_WAREHOUSE_ID || (HTTP_PATH.split("/").filter(Boolean).pop()),
      wait_timeout: "10s", on_wait_timeout: "CONTINUE", disposition: "INLINE", format: "JSON_ARRAY" })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `Databricks respondió HTTP ${res.status}`);
  let state = data.status?.state;
  let statement_id = data.statement_id;
  while (state === "PENDING" || state === "RUNNING") {
    await new Promise(r => setTimeout(r, 1200));
    const poll = await fetch(`${base}/api/2.0/sql/statements/${statement_id}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    const pd = await poll.json().catch(() => ({}));
    if (!poll.ok) throw new Error(pd.message || `Error consultando Databricks (${poll.status})`);
    state = pd.status?.state;
    if (state === "SUCCEEDED") return pd;
    if (state === "FAILED" || state === "CANCELED" || state === "CLOSED") throw new Error(pd.status?.error?.message || "La consulta SQL no se pudo ejecutar.");
  }
  if (state !== "SUCCEEDED") throw new Error(data.status?.error?.message || "Databricks no confirmó la ejecución.");
  return data;
}
async function ensureTable() {
  await statement(`CREATE SCHEMA IF NOT EXISTS ${ident(CATALOG)}.${ident(SCHEMA)}`);
  await statement(`CREATE TABLE IF NOT EXISTS ${fqTable()} (
    record_id STRING NOT NULL,
    sale_date DATE NOT NULL,
    product STRING NOT NULL,
    quantity DOUBLE NOT NULL,
    unit_price DOUBLE,
    revenue DOUBLE,
    source_file STRING,
    imported_at TIMESTAMP
  ) USING DELTA`);
}
const send = (res, status, body) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN || "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" }); res.end(JSON.stringify(body)); };
async function bodyJson(req) {
  let raw = ""; for await (const chunk of req) { raw += chunk; if (raw.length > 8_000_000) throw new Error("Archivo demasiado grande."); }
  return JSON.parse(raw || "{}");
}
const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  try {
    if (req.method === "GET" && req.url === "/api/health") {
      const err = configError();
      if (err) return send(res, 200, { connected: false, message: err });
      await statement("SELECT 1 AS connected");
      return send(res, 200, { connected: true, catalog: CATALOG, schema: SCHEMA, table: TABLE });
    }
    if (req.method === "POST" && req.url === "/api/setup") {
      await ensureTable();
      return send(res, 200, { ok: true, message: `Tabla ${CATALOG}.${SCHEMA}.${TABLE} preparada.` });
    }
    if (req.method === "POST" && req.url === "/api/sales/import") {
      const payload = await bodyJson(req);
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      if (!rows.length) return send(res, 400, { error: "No se recibieron ventas para guardar." });
      if (rows.length > 20000) return send(res, 400, { error: "Máximo 20,000 filas por carga." });
      await ensureTable();
      const source = String(payload.sourceFile || "ventas.csv").slice(0, 180);
      const values = rows.map(r => {
        const product = String(r.product || "").trim().slice(0, 180);
        const date = String(r.date || "").slice(0, 10);
        const quantity = Number(r.quantity);
        const price = r.unitPrice == null || r.unitPrice === "" ? null : Number(r.unitPrice);
        if (!product || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(quantity > 0) || !Number.isFinite(quantity) || (price !== null && (!Number.isFinite(price) || price < 0))) throw new Error("Hay una fila con producto, fecha, cantidad o precio inválido.");
        // La clave fecha+producto hace idempotente la reimportación de un CSV diario agregado.
        const id = crypto.createHash("sha256").update(`${date}|${product.toLocaleLowerCase("es")}`).digest("hex");
        const revenue = price === null ? "NULL" : num(quantity * price);
        return `(${str(id)}, CAST(${str(date)} AS DATE), ${str(product)}, ${num(quantity)}, ${price === null ? "NULL" : num(price)}, ${revenue}, ${str(source)}, current_timestamp())`;
      });
      const sql = `MERGE INTO ${fqTable()} t USING (SELECT * FROM VALUES ${values.join(",")} AS v(record_id,sale_date,product,quantity,unit_price,revenue,source_file,imported_at)) s ON t.record_id=s.record_id
        WHEN MATCHED THEN UPDATE SET sale_date=s.sale_date, product=s.product, quantity=s.quantity, unit_price=s.unit_price, revenue=s.revenue, source_file=s.source_file, imported_at=s.imported_at
        WHEN NOT MATCHED THEN INSERT (record_id,sale_date,product,quantity,unit_price,revenue,source_file,imported_at) VALUES (s.record_id,s.sale_date,s.product,s.quantity,s.unit_price,s.revenue,s.source_file,s.imported_at)`;
      await statement(sql);
      return send(res, 200, { ok: true, rows: rows.length, message: `${rows.length} registros guardados/actualizados en Databricks.` });
    }
    if (req.method === "GET" && req.url.startsWith("/api/sales/history")) {
      await ensureTable();
      const q = new URL(req.url, "http://localhost").searchParams;
      const from = q.get("from") || "2000-01-01", to = q.get("to") || "2100-12-31";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return send(res, 400, { error: "Rango de fechas inválido." });
      const result = await statement(`SELECT sale_date, product, SUM(quantity) quantity, SUM(revenue) revenue FROM ${fqTable()} WHERE sale_date BETWEEN DATE(${str(from)}) AND DATE(${str(to)}) GROUP BY sale_date, product ORDER BY sale_date, product`);
      const cols = result.manifest?.schema?.columns || [];
      const data = result.result?.data_array || [];
      return send(res, 200, { columns: cols.map(c => c.name), rows: data });
    }
    // Servir la aplicación web desde esta misma API local.
    if (req.method === "GET") {
      const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const filePath = path.resolve(__dirname, relative);
      if (filePath.startsWith(path.resolve(__dirname) + path.sep) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        const types = { ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8", ".json":"application/json; charset=utf-8" };
        res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream", "X-Content-Type-Options":"nosniff" });
        return fs.createReadStream(filePath).pipe(res);
      }
    }
    return send(res, 404, { error: "Ruta no encontrada." });
  } catch (e) { return send(res, 500, { error: e.message || "Error interno." }); }
});
server.listen(PORT, () => console.log(`SmartBasket API en http://localhost:${PORT}`));
