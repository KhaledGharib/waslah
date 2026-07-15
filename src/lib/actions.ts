// Execution engine: turns a reviewed plan task into a safe, idempotent write against
// a live Odoo instance. Nothing here runs without an explicit user click, and every
// write is gated by the allowlist below — a model outside it is refused before any
// network call is made.

import {
  type OdooCredentials,
  type OdooDomain,
  searchCount,
  createRecord,
  setConfigParam,
  getConfigParam,
  findModule,
  installModule,
  updateModuleList,
  modelExists,
} from "./odoo";

// --- Action shapes ---------------------------------------------------------

// Create a record only if a matching one does not already exist.
export type EnsureRecordAction = {
  kind: "ensure_record";
  model: string;
  // Fields that identify an existing record (the idempotency key).
  match: Record<string, string | number | boolean>;
  // Full field set used when creating. Should include the match fields.
  values: Record<string, string | number | boolean>;
};

// Install an Odoo module by its technical name (e.g. "l10n_sa").
export type InstallModuleAction = {
  kind: "install_module";
  module: string;
};

// Set a system configuration parameter (ir.config_parameter).
export type SetConfigParamAction = {
  kind: "set_config_param";
  key: string;
  value: string;
};

export type ExecutableAction =
  | EnsureRecordAction
  | InstallModuleAction
  | SetConfigParamAction;

// --- Safety allowlist ------------------------------------------------------

// The ONLY models the engine is permitted to write to via ensure_record. A model
// outside this set is rejected before any RPC — a hallucinated or malicious model
// name can never reach the customer's data. Keep this list conservative.
export const ALLOWED_MODELS: readonly string[] = [
  "crm.stage", // CRM pipeline stages
  "crm.team", // sales / CRM teams
  "utm.source", // lead sources
  "hr.leave.type", // time-off types
  "hr.department", // org departments
  "stock.warehouse", // warehouses
  "product.category", // product categories
] as const;

// The Odoo app (technical module name) that provides each allowlisted model. When a
// model is missing, its app is not installed — the engine installs this module first.
// Verified against a live Odoo 19 instance's available module list.
export const MODEL_MODULE: Record<string, string> = {
  "crm.stage": "crm",
  "crm.team": "crm",
  "utm.source": "utm",
  "hr.leave.type": "hr_holidays",
  "hr.department": "hr",
  "stock.warehouse": "stock",
  "product.category": "product",
};

// --- Validation ------------------------------------------------------------

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isScalarMap(v: unknown): v is Record<string, string | number | boolean> {
  if (!isPlainObject(v)) return false;
  return Object.values(v).every(
    (x) => typeof x === "string" || typeof x === "number" || typeof x === "boolean"
  );
}

// Validate an untrusted action (from the AI or persisted JSON). Returns a typed
// action if it is well-formed AND permitted, otherwise null — callers treat null
// as "this task is manual only".
export function validateAction(raw: unknown): ExecutableAction | null {
  if (!isPlainObject(raw)) return null;

  switch (raw.kind) {
    case "ensure_record": {
      if (typeof raw.model !== "string") return null;
      if (!ALLOWED_MODELS.includes(raw.model)) return null; // hard gate
      if (!isScalarMap(raw.match) || Object.keys(raw.match).length === 0) return null;
      if (!isScalarMap(raw.values) || Object.keys(raw.values).length === 0) return null;
      return { kind: "ensure_record", model: raw.model, match: raw.match, values: raw.values };
    }
    case "install_module": {
      if (typeof raw.module !== "string" || !/^[a-z0-9_]+$/.test(raw.module)) return null;
      return { kind: "install_module", module: raw.module };
    }
    case "set_config_param": {
      if (typeof raw.key !== "string" || !raw.key) return null;
      if (typeof raw.value !== "string") return null;
      return { kind: "set_config_param", key: raw.key, value: raw.value };
    }
    default:
      return null;
  }
}

// --- Execution -------------------------------------------------------------

export type ExecStatus = "applied" | "skipped" | "failed" | "preview";

export type ExecResult = {
  status: ExecStatus;
  message: string; // Arabic, user-facing
  detail?: string; // technical detail / Odoo error, for diagnostics
};

function domainFromMatch(match: Record<string, string | number | boolean>): OdooDomain {
  return Object.entries(match).map(([field, value]) => [field, "=", value]);
}

type ModuleStatus =
  | { state: "installed" }
  | { state: "installable"; id: number }
  | { state: "unavailable" };

// Resolve a module's status, refreshing the apps list once if it isn't found — a
// freshly-added module only becomes visible after "Update Apps List".
async function resolveModule(
  creds: OdooCredentials,
  uid: number,
  moduleName: string
): Promise<ModuleStatus> {
  let mod = await findModule(creds, uid, moduleName);
  if (!mod) {
    await updateModuleList(creds, uid);
    mod = await findModule(creds, uid, moduleName);
  }
  if (!mod) return { state: "unavailable" };
  if (mod.state === "installed") return { state: "installed" };
  return { state: "installable", id: mod.id };
}

// Execute a single action. When dryRun is true, no write is performed — the engine
// reports exactly what it *would* do (including whether it would be skipped).
export async function executeAction(
  action: ExecutableAction,
  creds: OdooCredentials,
  uid: number,
  dryRun: boolean
): Promise<ExecResult> {
  try {
    switch (action.kind) {
      case "ensure_record": {
        // Re-check the allowlist at execution time — defence in depth, and it means
        // this returns "failed" WITHOUT any network call for a disallowed model.
        if (!ALLOWED_MODELS.includes(action.model)) {
          return {
            status: "failed",
            message: "هذا الإجراء غير مسموح به لأسباب أمنية.",
            detail: `Model "${action.model}" is not in the allowlist.`,
          };
        }

        // If the model isn't present, the Odoo app that defines it isn't installed.
        // Install the required module first (or, on a dry run, report that we would).
        let installedModuleNote = "";
        if (!(await modelExists(creds, uid, action.model))) {
          const moduleName = MODEL_MODULE[action.model];
          if (!moduleName) {
            return {
              status: "failed",
              message: `النموذج «${action.model}» غير متاح ولا يمكن تحديد التطبيق المطلوب لتثبيته.`,
              detail: `No module mapping for ${action.model}.`,
            };
          }

          const status = await resolveModule(creds, uid, moduleName);
          if (status.state === "unavailable") {
            return {
              status: "failed",
              message: `التطبيق المطلوب «${moduleName}» غير متوفر على هذا الخادم.`,
              detail: `Module ${moduleName} (provides ${action.model}) not found even after update_list.`,
            };
          }

          if (dryRun) {
            const willInstall =
              status.state === "installable"
                ? `سيتم تثبيت التطبيق «${moduleName}» ثم `
                : "";
            return {
              status: "preview",
              message: `${willInstall}سيُنشأ سجل جديد في ${action.model}: ${describeValues(action.values)}`,
            };
          }

          if (status.state === "installable") {
            await installModule(creds, uid, status.id);
            installedModuleNote = ` (بعد تثبيت التطبيق «${moduleName}»)`;
            // After a registry reload the model should now exist.
            if (!(await modelExists(creds, uid, action.model))) {
              return {
                status: "failed",
                message: `تم تثبيت «${moduleName}» لكن النموذج «${action.model}» ما زال غير متاح.`,
                detail: `Model ${action.model} still missing after installing ${moduleName}.`,
              };
            }
          }
        }

        const domain = domainFromMatch(action.match);
        const existing = await searchCount(creds, uid, action.model, domain);

        if (existing > 0) {
          return {
            status: dryRun ? "preview" : "skipped",
            message: dryRun
              ? "موجود مسبقاً — لن يُنشأ تكرار."
              : "موجود مسبقاً — لم يُنشأ تكرار.",
          };
        }

        const label = describeValues(action.values);
        if (dryRun) {
          return {
            status: "preview",
            message: `سيُنشأ سجل جديد في ${action.model}: ${label}`,
          };
        }

        const newId = await createRecord(creds, uid, action.model, action.values);
        return {
          status: "applied",
          message: `تم إنشاء السجل: ${label}${installedModuleNote}`,
          detail: `${action.model} id=${newId}`,
        };
      }

      case "install_module": {
        const status = await resolveModule(creds, uid, action.module);
        if (status.state === "unavailable") {
          return {
            status: "failed",
            message: `الوحدة "${action.module}" غير متوفرة على هذا الخادم.`,
            detail: `Module ${action.module} not found in ir.module.module (after update_list).`,
          };
        }
        if (status.state === "installed") {
          return {
            status: dryRun ? "preview" : "skipped",
            message: `الوحدة "${action.module}" مثبّتة مسبقاً.`,
          };
        }
        if (dryRun) {
          return {
            status: "preview",
            message: `سيتم تثبيت الوحدة "${action.module}" (قد يستغرق وقتاً).`,
          };
        }
        await installModule(creds, uid, status.id);
        return { status: "applied", message: `تم تثبيت الوحدة "${action.module}".` };
      }

      case "set_config_param": {
        const current = await getConfigParam(creds, uid, action.key);
        if (current === action.value) {
          return {
            status: dryRun ? "preview" : "skipped",
            message: `القيمة مضبوطة مسبقاً على "${action.value}".`,
          };
        }
        if (dryRun) {
          return {
            status: "preview",
            message: `سيتم ضبط "${action.key}" على "${action.value}".`,
          };
        }
        await setConfigParam(creds, uid, action.key, action.value);
        return { status: "applied", message: `تم ضبط "${action.key}".` };
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "خطأ غير متوقع من أودو.";
    return { status: "failed", message: "فشل التنفيذ.", detail: message };
  }
}

// A short human label for a record's values (prefers a name-like field).
function describeValues(values: Record<string, string | number | boolean>): string {
  const named = values.name ?? values.code ?? values.display_name;
  if (named != null) return String(named);
  return Object.entries(values)
    .slice(0, 2)
    .map(([k, v]) => `${k}=${v}`)
    .join(", ");
}
