// Read-only verification: re-check each plan action against the live Odoo instance
// so we can show "what the plan intended" vs "what actually exists". Never writes.

import {
  type OdooCredentials,
  type OdooDomain,
  findModule,
  modelExists,
  searchCount,
  getConfigParam,
  getModelFields,
} from "./odoo";
import type { ExecutableAction } from "./actions";

export type VerifyStatus = "present" | "missing" | "unknown";
export type VerifyResult = { status: VerifyStatus; message: string };

export async function verifyAction(
  action: ExecutableAction,
  creds: OdooCredentials,
  uid: number
): Promise<VerifyResult> {
  try {
    switch (action.kind) {
      case "install_module": {
        const mod = await findModule(creds, uid, action.module);
        if (mod && mod.state === "installed") {
          return { status: "present", message: `الوحدة "${action.module}" مثبّتة.` };
        }
        return { status: "missing", message: `الوحدة "${action.module}" غير مثبّتة.` };
      }

      case "ensure_record":
      case "write_record": {
        if (!(await modelExists(creds, uid, action.model))) {
          return { status: "missing", message: `النموذج ${action.model} غير متاح على هذا الخادم.` };
        }
        const valid = await getModelFields(creds, uid, action.model);
        const domain: OdooDomain = Object.entries(action.match)
          .filter(([f]) => valid.has(f))
          .map(([f, v]) => [f, "=", v] as [string, string, unknown]);
        if (domain.length === 0) {
          return { status: "unknown", message: "تعذّر التحقق — حقول التطابق غير متوفرة." };
        }
        const count = await searchCount(creds, uid, action.model, domain);
        return count > 0
          ? { status: "present", message: `موجود في ${action.model} (${count}).` }
          : { status: "missing", message: `غير موجود في ${action.model}.` };
      }

      case "set_config_param": {
        const current = await getConfigParam(creds, uid, action.key);
        return current === action.value
          ? { status: "present", message: `مضبوط على "${action.value}".` }
          : { status: "missing", message: `القيمة الحالية: ${current || "غير مضبوط"}.` };
      }

      case "apply_settings": {
        // Settings map to groups/params/modules in complex, per-field ways; a reliable
        // read-back isn't feasible generically. Report as applied-but-unverifiable.
        return { status: "unknown", message: "إعداد يُطبَّق مباشرة — لا يمكن التحقق منه تلقائياً." };
      }
    }
  } catch (err) {
    return { status: "unknown", message: err instanceof Error ? err.message : "تعذّر التحقق." };
  }
}
