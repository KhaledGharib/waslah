// Minimal Odoo JSON-RPC client. We talk to Odoo only through its public JSON-RPC
// endpoint (/jsonrpc) — no changes to Odoo's internal code, matching the product promise.
//
// Docs: the endpoint accepts { service, method, args }.
//  - service "common", method "version"        -> server version info (no auth)
//  - service "common", method "authenticate"   -> returns a numeric uid or false
//  - service "object",  method "execute_kw"    -> ORM calls (search_read, etc.)

export type OdooCredentials = {
  url: string; // e.g. https://mycompany.odoo.com
  database: string;
  username: string;
  password: string;
};

export type OdooConnectResult = {
  ok: boolean;
  uid?: number;
  serverVersion?: string; // e.g. "19.0"
  serverSeries?: string; // major series as string
  error?: string;
};

function normalizeUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

// Module installs reload the registry and can take well over a minute; other calls
// should fail fast. Callers pass the appropriate timeout.
const DEFAULT_TIMEOUT = 20_000;
export const INSTALL_TIMEOUT = 180_000;

async function rpc<T>(
  url: string,
  service: string,
  method: string,
  args: unknown[],
  timeoutMs: number = DEFAULT_TIMEOUT
): Promise<T> {
  const res = await fetch(`${url}/jsonrpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      method: "call",
      params: { service, method, args },
      id: Math.floor(Math.random() * 1_000_000),
    }),
    // Odoo cloud can be slow to wake; give it room but don't hang forever.
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    throw new Error(`Odoo responded with HTTP ${res.status}`);
  }

  const body = (await res.json()) as { result?: T; error?: { data?: { message?: string }; message?: string } };
  if (body.error) {
    const msg = body.error.data?.message || body.error.message || "Odoo RPC error";
    throw new Error(msg);
  }
  return body.result as T;
}

// List the databases on a server so a non-technical user doesn't have to know the
// database name. Odoo exposes this via the "db" service, but many instances disable
// it (list_db = False) — callers must handle the thrown error and fall back to manual
// entry. Requires only the URL (no credentials).
export async function listDatabases(url: string): Promise<string[]> {
  const list = await rpc<unknown>(normalizeUrl(url), "db", "list", []);
  return Array.isArray(list) ? (list as string[]) : [];
}

export async function detectVersion(url: string): Promise<{ full: string; series: string }> {
  const info = await rpc<{ server_version: string; server_version_info?: unknown[] }>(
    normalizeUrl(url),
    "common",
    "version",
    []
  );
  const full = info.server_version ?? "unknown";
  const series = full.split(/[.+-]/)[0] ?? "unknown";
  return { full, series };
}

// Verify a full connection: detect version, then authenticate.
export async function verifyConnection(creds: OdooCredentials): Promise<OdooConnectResult> {
  const url = normalizeUrl(creds.url);
  try {
    const version = await detectVersion(url);

    const uid = await rpc<number | false>(url, "common", "authenticate", [
      creds.database,
      creds.username,
      creds.password,
      {},
    ]);

    if (!uid) {
      return {
        ok: false,
        serverVersion: version.full,
        serverSeries: version.series,
        error: "Authentication failed — check the database name, username, and password.",
      };
    }

    return { ok: true, uid, serverVersion: version.full, serverSeries: version.series };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not reach the Odoo server.";
    // Surface a clean, user-facing reason without leaking internals.
    return { ok: false, error: message };
  }
}

// Authenticate and return the numeric uid, or throw with a clean message.
export async function authenticate(creds: OdooCredentials): Promise<number> {
  const url = normalizeUrl(creds.url);
  const uid = await rpc<number | false>(url, "common", "authenticate", [
    creds.database,
    creds.username,
    creds.password,
    {},
  ]);
  if (!uid) throw new Error("Authentication failed — check the database name, username, and password.");
  return uid;
}

// Thin wrapper over the ORM `execute_kw` call. Everything below goes through here.
export async function executeKw<T>(
  creds: OdooCredentials,
  uid: number,
  model: string,
  method: string,
  args: unknown[],
  kwargs: Record<string, unknown> = {},
  timeoutMs: number = DEFAULT_TIMEOUT
): Promise<T> {
  return rpc<T>(
    normalizeUrl(creds.url),
    "object",
    "execute_kw",
    [creds.database, uid, creds.password, model, method, args, kwargs],
    timeoutMs
  );
}

export type CompanyReview = {
  companyName: string | null;
  country: string | null; // display name, e.g. "Saudi Arabia"
  vat: boolean; // whether a tax/VAT number is set on the main company
  companyCount: number; // >1 means multi-company
};

// Review the instance's company setup so the AI starts from what's already there
// instead of asking the user to re-key it. Reads res.company directly.
export async function reviewCompany(creds: OdooCredentials, uid: number): Promise<CompanyReview> {
  const rows = await executeKw<Array<{ name?: string; vat?: string | false; country_id?: [number, string] | false }>>(
    creds,
    uid,
    "res.company",
    "search_read",
    [[]],
    { fields: ["name", "vat", "country_id"], limit: 20 }
  );
  const main = rows[0];
  return {
    companyName: main?.name ?? null,
    country: Array.isArray(main?.country_id) ? main!.country_id[1] : null,
    vat: !!main?.vat,
    companyCount: rows.length,
  };
}

// Read installed modules so plans can be grounded in what's actually on the instance.
export async function listInstalledModules(creds: OdooCredentials, uid: number): Promise<string[]> {
  const rows = await executeKw<Array<{ name: string }>>(
    creds,
    uid,
    "ir.module.module",
    "search_read",
    [[["state", "=", "installed"]]],
    { fields: ["name"], limit: 500 }
  );
  return rows.map((r) => r.name);
}

// --- Generic ORM primitives used by the execution engine ---

export type OdooDomain = Array<[string, string, unknown]>;

// Whether a model is present on this instance. A model is absent when the Odoo app
// that defines it is not installed — we use this to give a clear "install the app
// first" message instead of a raw ORM error.
export async function modelExists(
  creds: OdooCredentials,
  uid: number,
  model: string
): Promise<boolean> {
  const count = await executeKw<number>(creds, uid, "ir.model", "search_count", [
    [["model", "=", model]],
  ]);
  return count > 0;
}

// The set of field names that actually exist on a model on THIS instance. Used to
// drop AI-invented fields before a write, so Odoo never throws "Invalid field".
export async function getModelFields(
  creds: OdooCredentials,
  uid: number,
  model: string
): Promise<Set<string>> {
  const res = await executeKw<Record<string, unknown>>(
    creds,
    uid,
    model,
    "fields_get",
    [],
    { attributes: ["type"] }
  );
  return new Set(Object.keys(res));
}

// Count records matching a domain — the basis of our idempotency check.
export async function searchCount(
  creds: OdooCredentials,
  uid: number,
  model: string,
  domain: OdooDomain
): Promise<number> {
  return executeKw<number>(creds, uid, model, "search_count", [domain]);
}

// Read a few records matching a domain (used to report what already exists).
export async function searchRead<T = Record<string, unknown>>(
  creds: OdooCredentials,
  uid: number,
  model: string,
  domain: OdooDomain,
  fields: string[],
  limit = 5
): Promise<T[]> {
  return executeKw<T[]>(creds, uid, model, "search_read", [domain], { fields, limit });
}

// Create a single record and return its new id.
export async function createRecord(
  creds: OdooCredentials,
  uid: number,
  model: string,
  values: Record<string, unknown>
): Promise<number> {
  return executeKw<number>(creds, uid, model, "create", [values]);
}

// Update every record matching a domain with the given values. Returns the number
// of records written (0 if none matched, so the caller can report "nothing to do").
export async function updateRecords(
  creds: OdooCredentials,
  uid: number,
  model: string,
  domain: OdooDomain,
  values: Record<string, unknown>
): Promise<number> {
  const ids = await executeKw<number[]>(creds, uid, model, "search", [domain]);
  if (ids.length === 0) return 0;
  await executeKw<boolean>(creds, uid, model, "write", [ids, values]);
  return ids.length;
}

// Apply an Odoo Settings screen: res.config.settings is a transient model — create a
// record with the desired values, then call execute() to commit them. This is how
// Odoo itself applies the toggles on every Settings page. Toggling some settings
// installs modules, so it uses the long timeout.
export async function applySettings(
  creds: OdooCredentials,
  uid: number,
  values: Record<string, unknown>
): Promise<void> {
  const id = await executeKw<number>(creds, uid, "res.config.settings", "create", [values]);
  await executeKw<unknown>(creds, uid, "res.config.settings", "execute", [[id]], {}, INSTALL_TIMEOUT);
}

// Set a system config parameter (ir.config_parameter). Idempotent by nature — Odoo
// overwrites the value for an existing key rather than duplicating it.
export async function setConfigParam(
  creds: OdooCredentials,
  uid: number,
  key: string,
  value: string
): Promise<void> {
  await executeKw<unknown>(creds, uid, "ir.config_parameter", "set_param", [key, value]);
}

// Read a config parameter's current value (false if unset).
export async function getConfigParam(
  creds: OdooCredentials,
  uid: number,
  key: string
): Promise<string | false> {
  return executeKw<string | false>(creds, uid, "ir.config_parameter", "get_param", [key]);
}

export type ModuleState = { id: number; name: string; state: string };

// Look up a module's install state by technical name (null if the module is unknown).
export async function findModule(
  creds: OdooCredentials,
  uid: number,
  moduleName: string
): Promise<ModuleState | null> {
  const rows = await executeKw<ModuleState[]>(
    creds,
    uid,
    "ir.module.module",
    "search_read",
    [[["name", "=", moduleName]]],
    { fields: ["id", "name", "state"], limit: 1 }
  );
  return rows[0] ?? null;
}

// Install a module by id. Assumes the caller has already checked it is not installed.
// This triggers dependency resolution and a registry reload, so it uses the long
// install timeout.
export async function installModule(
  creds: OdooCredentials,
  uid: number,
  moduleId: number
): Promise<void> {
  await executeKw<unknown>(
    creds,
    uid,
    "ir.module.module",
    "button_immediate_install",
    [[moduleId]],
    {},
    INSTALL_TIMEOUT
  );
}

// Refresh the list of available modules from the addons path (the "Update Apps
// List" action). Needed before a freshly-added module becomes visible.
export async function updateModuleList(creds: OdooCredentials, uid: number): Promise<void> {
  await executeKw<unknown>(creds, uid, "ir.module.module", "update_list", [], {}, INSTALL_TIMEOUT);
}
