// An in-memory fake Odoo that speaks the same JSON-RPC contract as a real instance,
// so the execution engine (src/lib/actions.ts → src/lib/odoo.ts) can be exercised
// end-to-end WITHOUT provisioning a real Odoo database. Point creds.url at the
// server this starts and every RPC the engine makes is served from memory.
//
// It implements only the slice the engine uses:
//   common.version / common.authenticate / db.list
//   object.execute_kw for: ir.model, ir.module.module, res.config.settings,
//   ir.config_parameter, res.company, and generic create/search/write on any model.

import http from "node:http";
import type { AddressInfo } from "node:net";

// --- Odoo "installability": which module provides which models -------------
// Installing a module makes its models exist (search on ir.model succeeds) and,
// for a fresh instance, is how a plan's install_module tasks light up the models
// that later ensure_record tasks write to.
const MODULE_MODELS: Record<string, string[]> = {
  base: ["res.company", "res.partner", "res.users", "res.config.settings"],
  product: ["product.template", "product.product", "product.category"],
  sale_management: ["sale.order", "sale.order.template", "crm.team"],
  crm: ["crm.lead", "crm.stage", "crm.team"],
  utm: ["utm.source", "utm.medium", "utm.campaign"],
  stock: ["stock.warehouse", "stock.location", "stock.picking"],
  account: ["account.move", "account.tax", "account.journal", "account.payment.term"],
  purchase: ["purchase.order"],
  purchase_requisition: ["purchase.requisition"],
  hr: ["hr.employee", "hr.department", "hr.job"],
  hr_holidays: ["hr.leave", "hr.leave.type"],
  hr_timesheet: ["account.analytic.line"],
  hr_expense: ["hr.expense"],
  sale_timesheet: [],
  project: ["project.project", "project.task"],
  mrp: ["mrp.production", "mrp.bom"],
  point_of_sale: ["pos.config", "pos.payment.method", "pos.order"],
  pos_restaurant: ["restaurant.table"],
  website: ["website"],
  fleet: ["fleet.vehicle"],
  l10n_sa: [],
};

// Stable ids for ir.module.module rows (real Odoo gives each module a db id).
const MODULE_NAMES = Object.keys(MODULE_MODELS);

// Field sets per model (fields_get). The engine drops any field a model doesn't
// have, so these must include every field the plans legitimately write — and
// deliberately EXCLUDE invented ones, which is what the drop-behavior test checks.
const FIELDS: Record<string, string[]> = {
  "crm.stage": ["id", "name", "sequence", "is_won", "fold"],
  "crm.team": ["id", "name", "user_id"],
  "crm.lead": ["id", "name", "stage_id"],
  "utm.source": ["id", "name"],
  "hr.leave.type": ["id", "name", "allocation_type"],
  "stock.warehouse": ["id", "name", "code"],
  "stock.location": ["id", "name"],
  "pos.config": ["id", "name"],
  "pos.payment.method": ["id", "name", "is_cash_count"],
  "res.company": ["id", "name", "vat", "country_id", "currency_id"],
};
const DEFAULT_FIELDS = ["id", "name", "display_name"];

// res.config.settings gathers fields from every installed app.
const SETTINGS_BASE = ["group_uom", "group_multi_currency"];
const SETTINGS_BY_MODULE: Record<string, string[]> = {
  sale_management: ["group_sale_order_template", "group_discount_per_so_line", "group_sale_delivery_address"],
  stock: ["group_stock_production_lot", "group_stock_multi_locations"],
  account: ["module_account_accountant"],
};

type Rec = Record<string, unknown> & { id: number };
type Store = { seq: number; records: Rec[] };

export type FakeOdoo = {
  url: string;
  close: () => Promise<void>;
  // Introspection helpers for assertions.
  count: (model: string) => number;
  records: (model: string) => Rec[];
  installed: (module: string) => boolean;
  appliedSettings: Record<string, unknown>;
};

function eq(current: unknown, value: unknown): boolean {
  if (Array.isArray(current)) return current[0] === value; // many2one => [id, name]
  return current === value || String(current) === String(value);
}

function matchDomain(rec: Rec, domain: Array<[string, string, unknown]>): boolean {
  return domain.every(([field, op, value]) => {
    const cur = rec[field];
    if (op === "=") return eq(cur, value);
    if (op === "!=") return !eq(cur, value);
    if (op === "in") return Array.isArray(value) && value.some((v) => eq(cur, v));
    return false;
  });
}

export async function startFakeOdoo(opts?: { password?: string }): Promise<FakeOdoo> {
  const password = opts?.password ?? "admin";
  const installedModules = new Set<string>(["base", "product"]);
  const stores = new Map<string, Store>();
  const params = new Map<string, string>();
  const appliedSettings: Record<string, unknown> = {};
  const pendingSettings = new Map<number, Record<string, unknown>>();

  // Seed one company so res.company reads behave like a real instance.
  stores.set("res.company", {
    seq: 1,
    records: [{ id: 1, name: "شركة الاختبار", vat: false, country_id: false, currency_id: [1, "SAR"] }],
  });

  const providesModel = (model: string): boolean =>
    [...installedModules].some((m) => (MODULE_MODELS[m] ?? []).includes(model));

  // ir.model / res.config.settings / config params exist as long as base is installed.
  const modelExists = (model: string): boolean =>
    model === "res.config.settings" || model === "ir.model" || model === "ir.module.module" || model === "ir.config_parameter"
      ? true
      : providesModel(model);

  const fieldsOf = (model: string): string[] => {
    if (model === "res.config.settings") {
      const dynamic = [...installedModules].flatMap((m) => SETTINGS_BY_MODULE[m] ?? []);
      return [...SETTINGS_BASE, ...dynamic];
    }
    return FIELDS[model] ?? DEFAULT_FIELDS;
  };

  const store = (model: string): Store => {
    let s = stores.get(model);
    if (!s) {
      s = { seq: 0, records: [] };
      stores.set(model, s);
    }
    return s;
  };

  // --- ORM dispatch --------------------------------------------------------
  function executeKw(model: string, method: string, mArgs: unknown[], kwargs: Record<string, unknown>): unknown {
    // Model-specific handlers first.
    if (model === "ir.model" && method === "search_count") {
      const domain = (mArgs[0] ?? []) as Array<[string, string, unknown]>;
      const target = domain.find((d) => d[0] === "model")?.[2];
      return typeof target === "string" && modelExists(target) ? 1 : 0;
    }

    if (model === "ir.module.module") {
      if (method === "search_read") {
        const domain = (mArgs[0] ?? []) as Array<[string, string, unknown]>;
        const byName = domain.find((d) => d[0] === "name")?.[2] as string | undefined;
        const byState = domain.find((d) => d[0] === "state")?.[2] as string | undefined;
        let names = MODULE_NAMES;
        if (byName) names = names.filter((n) => n === byName);
        if (byState === "installed") names = names.filter((n) => installedModules.has(n));
        return names.map((n) => ({
          id: MODULE_NAMES.indexOf(n) + 1,
          name: n,
          state: installedModules.has(n) ? "installed" : "uninstalled",
        }));
      }
      if (method === "button_immediate_install") {
        const ids = (mArgs[0] ?? []) as number[];
        for (const id of ids) {
          const name = MODULE_NAMES[id - 1];
          if (name) installedModules.add(name);
        }
        return true;
      }
      if (method === "update_list") return [0, 0];
    }

    if (model === "res.config.settings") {
      if (method === "create") {
        const values = (mArgs[0] ?? {}) as Record<string, unknown>;
        const s = store("res.config.settings");
        const id = ++s.seq;
        pendingSettings.set(id, values);
        return id;
      }
      if (method === "execute") {
        const ids = (mArgs[0] ?? []) as number[];
        for (const id of ids) {
          const values = pendingSettings.get(id) ?? {};
          Object.assign(appliedSettings, values);
          pendingSettings.delete(id);
        }
        return true;
      }
    }

    if (model === "ir.config_parameter") {
      if (method === "get_param") {
        const key = mArgs[0] as string;
        return params.has(key) ? params.get(key)! : false;
      }
      if (method === "set_param") {
        params.set(mArgs[0] as string, String(mArgs[1]));
        return true;
      }
    }

    // Generic ORM for any real model.
    const s = store(model);
    const validFields = new Set(fieldsOf(model));
    switch (method) {
      case "fields_get": {
        const out: Record<string, { type: string }> = {};
        for (const f of validFields) out[f] = { type: f.endsWith("_id") ? "many2one" : "char" };
        return out;
      }
      case "search_count": {
        const domain = (mArgs[0] ?? []) as Array<[string, string, unknown]>;
        return s.records.filter((r) => matchDomain(r, domain)).length;
      }
      case "search": {
        const domain = (mArgs[0] ?? []) as Array<[string, string, unknown]>;
        return s.records.filter((r) => matchDomain(r, domain)).map((r) => r.id);
      }
      case "search_read": {
        const domain = (mArgs[0] ?? []) as Array<[string, string, unknown]>;
        const fields = (kwargs.fields as string[]) ?? [...validFields];
        const limit = (kwargs.limit as number) ?? Infinity;
        return s.records
          .filter((r) => matchDomain(r, domain))
          .slice(0, limit)
          .map((r) => {
            const row: Record<string, unknown> = { id: r.id };
            for (const f of fields) row[f] = f in r ? r[f] : false;
            return row;
          });
      }
      case "create": {
        const values = (mArgs[0] ?? {}) as Record<string, unknown>;
        const id = ++s.seq;
        s.records.push({ ...values, id });
        return id;
      }
      case "write": {
        const ids = (mArgs[0] ?? []) as number[];
        const values = (mArgs[1] ?? {}) as Record<string, unknown>;
        for (const r of s.records) if (ids.includes(r.id)) Object.assign(r, values);
        return true;
      }
      default:
        throw new Error(`FakeOdoo: unhandled ${model}.${method}`);
    }
  }

  // --- JSON-RPC envelope ---------------------------------------------------
  function handleCall(params_: { service: string; method: string; args: unknown[] }): unknown {
    const { service, method, args } = params_;
    if (service === "db" && method === "list") return ["waslah_test"];
    if (service === "common" && method === "version") {
      return { server_version: "19.0+e", server_version_info: [19, 0, 0, "final", 0, "e"] };
    }
    if (service === "common" && method === "authenticate") {
      const [, , pwd] = args as [string, string, string];
      return pwd === password ? 2 : false;
    }
    if (service === "object" && method === "execute_kw") {
      const [, , , model, m, mArgs, kwargs] = args as [
        string,
        number,
        string,
        string,
        string,
        unknown[],
        Record<string, unknown>,
      ];
      return executeKw(model, m, mArgs ?? [], kwargs ?? {});
    }
    throw new Error(`FakeOdoo: unhandled ${service}.${method}`);
  }

  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let id: unknown = null;
      try {
        const parsed = JSON.parse(body) as { id?: unknown; params: { service: string; method: string; args: unknown[] } };
        id = parsed.id ?? null;
        const result = handleCall(parsed.params);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
      } catch (err) {
        const message = err instanceof Error ? err.message : "error";
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id, error: { code: 200, message, data: { message } } }));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    count: (model) => stores.get(model)?.records.length ?? 0,
    records: (model) => stores.get(model)?.records ?? [],
    installed: (module) => installedModules.has(module),
    appliedSettings,
  };
}
