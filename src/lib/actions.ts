// Execution engine: turns a reviewed plan task into an idempotent write against a
// live Odoo instance. Full-automation mode — the engine can create/update ANY Odoo
// model and apply Odoo's Settings screens. It is NOT allowed to delete records or
// call arbitrary methods (configuration never needs that, and it can't be previewed).
// The dry-run preview is the safety guard: nothing is written until the user confirms.

import {
  type OdooCredentials,
  type OdooDomain,
  searchCount,
  searchRead,
  getModelFields,
  createRecord,
  updateRecords,
  applySettings,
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
  match: Record<string, string | number | boolean>; // idempotency key
  values: Record<string, string | number | boolean>; // full field set for create
};

// Update every record matching `match` with `values`.
export type WriteRecordAction = {
  kind: "write_record";
  model: string;
  match: Record<string, string | number | boolean>; // which records to update
  values: Record<string, string | number | boolean>; // fields to set
};

// Apply an Odoo Settings screen (res.config.settings).
export type ApplySettingsAction = {
  kind: "apply_settings";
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
  | WriteRecordAction
  | ApplySettingsAction
  | InstallModuleAction
  | SetConfigParamAction;

// --- Module mapping --------------------------------------------------------

// For well-known models we know which Odoo app provides them, so a missing model can
// be auto-installed before writing. Models not listed here still work — they just
// require their app to be installed already (the engine reports that clearly).
export const MODEL_MODULE: Record<string, string> = {
  "crm.stage": "crm",
  "crm.team": "crm",
  "crm.lead": "crm",
  "utm.source": "utm",
  "hr.leave.type": "hr_holidays",
  "hr.department": "hr",
  "hr.job": "hr",
  "hr.employee": "hr",
  "stock.warehouse": "stock",
  "stock.location": "stock",
  "product.category": "product",
  "product.template": "product",
  "product.product": "product",
  "account.tax": "account",
  "account.journal": "account",
  "account.payment.term": "account",
  "sale.order": "sale",
  "purchase.order": "purchase",
  "project.project": "project",
  "fleet.vehicle": "fleet",
};

// --- Validation ------------------------------------------------------------

// Odoo technical model names: lowercase letters/digits/underscores, dot-separated.
const MODEL_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isScalarMap(v: unknown): v is Record<string, string | number | boolean> {
  if (!isPlainObject(v)) return false;
  const entries = Object.values(v);
  if (entries.length === 0) return false;
  return entries.every(
    (x) => typeof x === "string" || typeof x === "number" || typeof x === "boolean"
  );
}

// Validate an untrusted action (from the AI or persisted JSON). Returns a typed
// action if well-formed, otherwise null — callers treat null as "manual only".
export function validateAction(raw: unknown): ExecutableAction | null {
  if (!isPlainObject(raw)) return null;

  switch (raw.kind) {
    case "ensure_record": {
      if (typeof raw.model !== "string" || !MODEL_RE.test(raw.model)) return null;
      if (!isScalarMap(raw.match) || !isScalarMap(raw.values)) return null;
      return { kind: "ensure_record", model: raw.model, match: raw.match, values: raw.values };
    }
    case "write_record": {
      if (typeof raw.model !== "string" || !MODEL_RE.test(raw.model)) return null;
      if (!isScalarMap(raw.match) || !isScalarMap(raw.values)) return null;
      return { kind: "write_record", model: raw.model, match: raw.match, values: raw.values };
    }
    case "apply_settings": {
      if (!isScalarMap(raw.values)) return null;
      return { kind: "apply_settings", values: raw.values };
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

type Scalars = Record<string, string | number | boolean>;

// A clean "nothing to do" outcome — preview during dry-run, skipped on apply.
// Never surfaces as an error, so a plan can finish with zero failures.
function skip(dryRun: boolean, message: string): ExecResult {
  return { status: dryRun ? "preview" : "skipped", message };
}

// Trailing note listing fields we ignored because the instance doesn't have them.
function droppedNote(dropped: string[]): string {
  return dropped.length ? ` (تُجوهلت حقول غير متوفرة: ${dropped.join(", ")})` : "";
}

// Split a value map into fields that exist on the model and those that don't.
function pickValid(values: Scalars, valid: Set<string>): { kept: Scalars; dropped: string[] } {
  const kept: Scalars = {};
  const dropped: string[] = [];
  for (const [k, v] of Object.entries(values)) {
    if (valid.has(k)) kept[k] = v;
    else dropped.push(k);
  }
  return { kept, dropped };
}

type ModuleStatus =
  | { state: "installed" }
  | { state: "installable"; id: number }
  | { state: "unavailable" };

// Resolve a module's status, refreshing the apps list once if it isn't found.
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

// Ensure the model exists, auto-installing its providing app when we know it. Returns
// null on success, or an ExecResult describing why it couldn't be made available.
async function ensureModelAvailable(
  creds: OdooCredentials,
  uid: number,
  model: string,
  dryRun: boolean
): Promise<ExecResult | null | { note: string }> {
  if (await modelExists(creds, uid, model)) return null;

  const moduleName = MODEL_MODULE[model];
  if (!moduleName) {
    return {
      status: "failed",
      message: `النموذج «${model}» غير متاح — ثبّت التطبيق الذي يوفّره أولاً.`,
      detail: `Model ${model} not present and no known providing module.`,
    };
  }

  const status = await resolveModule(creds, uid, moduleName);
  if (status.state === "unavailable") {
    return {
      status: "failed",
      message: `التطبيق المطلوب «${moduleName}» غير متوفر على هذا الخادم.`,
      detail: `Module ${moduleName} (provides ${model}) not found even after update_list.`,
    };
  }
  if (dryRun) {
    return {
      status: "preview",
      message:
        status.state === "installable"
          ? `سيتم تثبيت التطبيق «${moduleName}» أولاً.`
          : "",
    };
  }
  if (status.state === "installable") {
    await installModule(creds, uid, status.id);
    if (!(await modelExists(creds, uid, model))) {
      return {
        status: "failed",
        message: `تم تثبيت «${moduleName}» لكن النموذج «${model}» ما زال غير متاح.`,
        detail: `Model ${model} still missing after installing ${moduleName}.`,
      };
    }
    return { note: ` (بعد تثبيت التطبيق «${moduleName}»)` };
  }
  return null;
}

// Execute a single action. When dryRun is true, no write is performed.
export async function executeAction(
  action: ExecutableAction,
  creds: OdooCredentials,
  uid: number,
  dryRun: boolean
): Promise<ExecResult> {
  try {
    switch (action.kind) {
      case "ensure_record": {
        const avail = await ensureModelAvailable(creds, uid, action.model, dryRun);
        if (avail && "status" in avail) {
          if (avail.status === "failed") return avail;
          // dry-run install note — fall through to describe the create below.
        }
        const installNote = avail && "note" in avail ? avail.note : "";
        const modelPresent = await modelExists(creds, uid, action.model);

        // Drop fields the model doesn't actually have, so Odoo never throws
        // "Invalid field". Only possible once the model exists on the instance.
        let match = action.match;
        let values = action.values;
        let dropped: string[] = [];
        if (modelPresent) {
          const valid = await getModelFields(creds, uid, action.model);
          const m = pickValid(action.match, valid);
          const v = pickValid(action.values, valid);
          match = m.kept;
          values = v.kept;
          dropped = [...new Set([...m.dropped, ...v.dropped])];
          if (Object.keys(match).length === 0) {
            return skip(dryRun, `تعذّر التحقق — حقول التطابق غير متوفرة في ${action.model}: ${dropped.join(", ")}`);
          }
          if (Object.keys(values).length === 0) {
            return skip(dryRun, `لا حقول صالحة لإنشاء سجل في ${action.model}.`);
          }
        }

        const domain = domainFromMatch(match);
        const existing = modelPresent ? await searchCount(creds, uid, action.model, domain) : 0;
        if (existing > 0) {
          return {
            status: dryRun ? "preview" : "skipped",
            message: dryRun ? "موجود مسبقاً — لن يُنشأ تكرار." : "موجود مسبقاً — لم يُنشأ تكرار.",
          };
        }

        const label = describeValues(values);
        const note = droppedNote(dropped);
        if (dryRun) {
          const prefix = avail && "status" in avail && avail.message ? `${avail.message} ثم ` : "";
          return { status: "preview", message: `${prefix}سيُنشأ سجل جديد في ${action.model}: ${label}${note}` };
        }

        const newId = await createRecord(creds, uid, action.model, values);
        return {
          status: "applied",
          message: `تم إنشاء السجل: ${label}${installNote}${note}`,
          detail: `${action.model} id=${newId}`,
        };
      }

      case "write_record": {
        const avail = await ensureModelAvailable(creds, uid, action.model, dryRun);
        if (avail && "status" in avail && avail.status === "failed") return avail;
        const modelPresent = await modelExists(creds, uid, action.model);

        let match = action.match;
        let values = action.values;
        let dropped: string[] = [];
        if (modelPresent) {
          const valid = await getModelFields(creds, uid, action.model);
          const m = pickValid(action.match, valid);
          const v = pickValid(action.values, valid);
          match = m.kept;
          values = v.kept;
          dropped = [...new Set([...m.dropped, ...v.dropped])];
          if (Object.keys(match).length === 0) {
            return skip(dryRun, `تعذّر التحديد — حقول التطابق غير متوفرة في ${action.model}: ${dropped.join(", ")}`);
          }
          if (Object.keys(values).length === 0) {
            return skip(dryRun, `لا حقول صالحة للتحديث في ${action.model}.`);
          }
        }

        const domain = domainFromMatch(match);
        const count = modelPresent ? await searchCount(creds, uid, action.model, domain) : 0;
        if (count === 0) {
          return skip(dryRun, `لا يوجد سجل مطابق في ${action.model} للتحديث.`);
        }

        // Skip when every matching record already holds these values (true no-op on re-run).
        const fields = Object.keys(values);
        const rows = await searchRead<Record<string, unknown>>(creds, uid, action.model, domain, fields, Math.min(count, 200));
        const needsWrite = rows.some((r) => fields.some((f) => !valueEquals(values[f], r[f])));

        const label = describeValues(values);
        const note = droppedNote(dropped);
        if (!needsWrite) {
          return skip(dryRun, `القيم مضبوطة مسبقاً في ${action.model} — لا حاجة للتحديث.${note}`);
        }
        if (dryRun) {
          return { status: "preview", message: `سيُحدَّث ${count} سجل في ${action.model}: ${label}${note}` };
        }

        const n = await updateRecords(creds, uid, action.model, domain, values);
        return { status: "applied", message: `تم تحديث ${n} سجل في ${action.model}: ${label}${note}` };
      }

      case "apply_settings": {
        // res.config.settings gathers fields from every installed app; drop any the
        // instance doesn't have so a wrong toggle name can't fail the whole action.
        const valid = await getModelFields(creds, uid, "res.config.settings");
        const { kept, dropped } = pickValid(action.values, valid);
        const note = droppedNote(dropped);
        if (Object.keys(kept).length === 0) {
          return skip(dryRun, `تم تخطي الإعدادات — غير متوفرة على هذا الخادم: ${dropped.join(", ")}`);
        }
        const label = describeValues(kept);
        if (dryRun) {
          return { status: "preview", message: `ستُطبَّق إعدادات أودو: ${label}${note}` };
        }
        await applySettings(creds, uid, kept);
        return { status: "applied", message: `تم تطبيق الإعدادات: ${label}${note}` };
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
          return { status: dryRun ? "preview" : "skipped", message: `الوحدة "${action.module}" مثبّتة مسبقاً.` };
        }
        if (dryRun) {
          return { status: "preview", message: `سيتم تثبيت الوحدة "${action.module}" (قد يستغرق وقتاً).` };
        }
        await installModule(creds, uid, status.id);
        return { status: "applied", message: `تم تثبيت الوحدة "${action.module}".` };
      }

      case "set_config_param": {
        const current = await getConfigParam(creds, uid, action.key);
        if (current === action.value) {
          return { status: dryRun ? "preview" : "skipped", message: `القيمة مضبوطة مسبقاً على "${action.value}".` };
        }
        if (dryRun) {
          return { status: "preview", message: `سيتم ضبط "${action.key}" على "${action.value}".` };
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

// Whether an Odoo-read field value already equals the target scalar we'd write.
// Relational fields read back as [id, name] — compare against the id. Everything
// else compares by value, with a string fallback for number/selection mismatches.
function valueEquals(target: string | number | boolean, current: unknown): boolean {
  if (Array.isArray(current)) return current[0] === target; // many2one => [id, name]
  if (typeof target === "boolean" || typeof current === "boolean") return current === target;
  return current === target || String(current) === String(target);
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
