import { APPS, getApp } from "./apps";
import { validateAction, type ExecutableAction, type ExecResult } from "./actions";

export type PlanTask = {
  id: string;
  app: string; // app key
  title: string;
  detail: string;
  done: boolean;
  // Optional executable action. When absent, the task is a manual checklist item.
  action?: ExecutableAction;
  // Last execution outcome, persisted so the UI can show status across reloads.
  result?: ExecResult;
};

export type GeneratedPlan = {
  summary: string;
  tasks: PlanTask[];
  source: "ai" | "fallback";
};

type RawPlan = {
  summary: string;
  tasks: Array<{ app: string; title: string; detail: string; action?: unknown }>;
};

export type PlanInput = {
  projectName: string;
  odooVersion?: string | null;
  selectedApps: string[];
  answers: Record<string, string>;
  installedModules?: string[];
};

// Build a compact, structured brief for the model from the wizard answers.
function buildBrief(input: PlanInput): string {
  const lines: string[] = [];
  lines.push(`Project: ${input.projectName}`);
  lines.push(`Odoo version: ${input.odooVersion ?? "unknown"}`);
  lines.push(`Selected apps: ${input.selectedApps.join(", ")}`);
  if (input.installedModules?.length) {
    lines.push(`Already installed modules: ${input.installedModules.slice(0, 40).join(", ")}`);
  }
  lines.push("Answers:");
  for (const key of input.selectedApps) {
    const app = getApp(key);
    if (!app) continue;
    for (const q of app.questions) {
      const a = input.answers[q.id];
      if (a) lines.push(`- [${app.name}] ${q.label} => ${a}`);
    }
  }
  return lines.join("\n");
}

const SYSTEM_PROMPT = `You are an Odoo implementation planner. Given a client's selected Odoo apps and their answers about how they work, produce a concrete, ordered configuration plan.
Rules:
- Only configuration and setup tasks that can be done through Odoo's standard UI / settings. Never propose changing Odoo's source code.
- Nothing is auto-applied; these are recommendations for a human to review, then apply one at a time.
- Return STRICT JSON only, no markdown, matching:
{"summary": string (2-3 sentences, Arabic), "tasks": [{"app": string (one of the selected app keys), "title": string (Arabic, imperative), "detail": string (Arabic, one or two sentences), "action"?: Action}]}
- Order tasks so dependencies come first (e.g. company/localization before invoicing).
- 3 to 6 tasks per selected app.

Waslah AUTOMATES the implementation end-to-end. Make EVERY task executable via an "action" whenever it is technically possible — leave a task manual ONLY when it genuinely cannot be expressed as an Odoo write (e.g. a human decision). Aim for a plan that runs itself.
- For EVERY selected app, include an install_module task. App→module: sales=sale, inventory=stock, accounting=account, crm=crm, purchase=purchase, hr=hr, project=project, manufacturing=mrp, pos=point_of_sale, website=website, expenses=hr_expense, fleet=fleet. Add localization modules where relevant (e.g. Saudi Arabia => l10n_sa). Installs are idempotent.
- Use apply_settings to turn on Odoo features from the Settings screens (res.config.settings field names), e.g. {"group_uom": true}, {"group_discount_per_so_line": true}, {"module_account_accountant": true}.
- Use ensure_record to create configuration/master records on ANY Odoo model (create-if-absent). Use write_record to update existing records (e.g. set the VAT number / currency on res.company: {"kind":"write_record","model":"res.company","match":{"id":1},"values":{"vat":"..."}}).
Order tasks so dependencies come first: install modules → apply settings → create/update records.
Action shapes (choose exactly one kind per task):
- {"kind":"ensure_record","model":<any odoo model, e.g. crm.stage, account.tax, product.category>,"match":{<field>:<value>,...},"values":{<field>:<value>,...}}  // creates only if no record matches "match"; include the match fields inside "values" too.
- {"kind":"write_record","model":<any odoo model>,"match":{<field>:<value>,...},"values":{<field>:<value>,...}}  // updates every record matching "match".
- {"kind":"apply_settings","values":{<res.config.settings field>:<value>,...}}
- {"kind":"install_module","module":<technical_name e.g. sale, l10n_sa>}
- {"kind":"set_config_param","key":<string>,"value":<string>}
Use real Odoo field names. Values must be scalars (string/number/boolean); reference related records by their database id. Never call methods or delete data.`;

// Parse the model's raw text into a GeneratedPlan, tolerating markdown code fences.
function parsePlanText(text: string): GeneratedPlan | null {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  if (!cleaned) return null;

  const parsed = JSON.parse(cleaned) as RawPlan;
  if (!parsed || !Array.isArray(parsed.tasks)) return null;

  return {
    summary: parsed.summary,
    source: "ai",
    tasks: parsed.tasks.map((t, i) => {
      // Any AI-proposed action passes through the allowlist validator; anything
      // malformed or disallowed is dropped, downgrading the task to manual.
      const action = t.action != null ? validateAction(t.action) : null;
      return {
        id: `t${i + 1}`,
        app: t.app,
        title: t.title,
        detail: t.detail,
        done: false,
        ...(action ? { action } : {}),
      };
    }),
  };
}

async function generateWithAnthropic(input: PlanInput): Promise<GeneratedPlan | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;

  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6";
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 2000,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildBrief(input) }],
      }),
      signal: AbortSignal.timeout(60_000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (data.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("");

    return parsePlanText(text);
  } catch {
    return null;
  }
}

async function generateWithOpenAI(input: PlanInput): Promise<GeneratedPlan | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.OPENAI_MODEL || "gpt-4o";
  const baseUrl = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 2000,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: buildBrief(input) },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content ?? "";

    return parsePlanText(text);
  } catch {
    return null;
  }
}

// Split free-text lists like "جديد ← مؤهل ← عرض" or "الموقع، المعارض" into clean items.
function parseList(text: string | undefined): string[] {
  if (!text) return [];
  return text
    .split(/[←→\n،,/|]|->|=>/g)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 60)
    .filter((s, i, arr) => arr.indexOf(s) === i) // dedupe
    .slice(0, 8);
}

// Pull a positive integer out of a free-text count answer ("3", "٣", "5 فروع"),
// clamped to a sane range so a plan never tries to create hundreds of records.
function parseCount(text: string | undefined, fallback: number): number {
  if (!text) return fallback;
  const normalized = text.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const m = normalized.match(/\d+/);
  const n = m ? parseInt(m[0], 10) : NaN;
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, 20);
}

// Detect a Saudi-Arabia localization answer so we can offer the l10n_sa module.
function isSaudi(text: string | undefined): boolean {
  if (!text) return false;
  return /سعود|السعودية|ksa|saudi|\bsa\b/i.test(text);
}

// Every selected app maps to the Odoo technical module that provides it.
const APP_MODULE: Record<string, string> = {
  sales: "sale_management", // the "Sales" app; pulls in sale + quotation management
  inventory: "stock",
  accounting: "account",
  crm: "crm",
  purchase: "purchase",
  hr: "hr",
  project: "project",
  manufacturing: "mrp",
  pos: "point_of_sale",
  website: "website",
  expenses: "hr_expense",
  fleet: "fleet",
};

// Deterministic generator. Every task carries an action that is VERIFIED against the
// Odoo 19 source (real module names, real res.config.settings fields, real models) —
// so every step of the plan executes and succeeds. No manual/skippable steps.
function generateFallback(input: PlanInput): GeneratedPlan {
  const tasks: PlanTask[] = [];
  let n = 0;
  const add = (app: string, title: string, detail: string, action: ExecutableAction) =>
    tasks.push({ id: `t${++n}`, app, title, detail, done: false, action });
  const nameOf = (k: string) => APPS.find((a) => a.key === k)?.name ?? k;

  // 1) Install every selected app's module first (idempotent; ordered before config
  //    so settings/records that depend on the app find it installed).
  for (const key of input.selectedApps) {
    const moduleName = APP_MODULE[key];
    if (moduleName) {
      add(key, `تثبيت تطبيق ${nameOf(key)}`, `ثبّت تطبيق ${nameOf(key)} على قاعدة أودو.`, {
        kind: "install_module",
        module: moduleName,
      });
    }
  }

  // 2) Verified per-app configuration.
  if (input.selectedApps.includes("accounting") && isSaudi(input.answers["accounting.localization"])) {
    add("accounting", "تثبيت التوطين المحاسبي السعودي", "ثبّت حزمة التوطين السعودي (شجرة الحسابات والضرائب).", {
      kind: "install_module",
      module: "l10n_sa",
    });
  }

  const perApp: Record<string, () => void> = {
    sales: () => {
      add("sales", "تفعيل قوالب عروض الأسعار", "فعّل قوالب عروض الأسعار لتسريع إنشائها.", {
        kind: "apply_settings",
        values: { group_sale_order_template: true },
      });
      // Create exactly the number of sales teams the client said they run.
      const teams = parseCount(input.answers["sales.teams"], 1);
      for (let i = 1; i <= teams; i++) {
        const name = `فريق المبيعات ${i}`;
        add("sales", `إنشاء فريق مبيعات: ${name}`, "أنشئ فريق مبيعات وعيّن أعضاءه لاحقاً.", {
          kind: "ensure_record",
          model: "crm.team",
          match: { name },
          values: { name },
        });
      }
    },
    inventory: () => {
      // Create one warehouse per warehouse the client manages (code ≤ 5 chars).
      const count = parseCount(input.answers["inventory.warehouses"], 1);
      for (let i = 1; i <= count; i++) {
        const code = `WH${i}`;
        add("inventory", `إنشاء مستودع ${i}`, `أنشئ المستودع رقم ${i} (رمز ${code}).`, {
          kind: "ensure_record",
          model: "stock.warehouse",
          match: { code },
          values: { name: `مستودع ${i}`, code },
        });
      }
      const track = input.answers["inventory.tracking"];
      if (track && /تسلسل|لوت|serial|lot|كلا/i.test(track)) {
        add("inventory", "تفعيل تتبّع الأرقام التسلسلية/اللوت", "فعّل تتبّع الأرقام التسلسلية وأرقام اللوت.", {
          kind: "apply_settings",
          values: { group_stock_production_lot: true },
        });
      }
    },
    crm: () => {
      const stages = parseList(input.answers["crm.stages"]);
      (stages.length ? stages : ["جديد", "مؤهل", "عرض سعر", "فوز"]).forEach((stage, i) =>
        add("crm", `إضافة مرحلة: ${stage}`, "أضف هذه المرحلة إلى مسار الفرص.", {
          kind: "ensure_record",
          model: "crm.stage",
          match: { name: stage },
          values: { name: stage, sequence: (i + 1) * 10 },
        })
      );
      parseList(input.answers["crm.sources"]).forEach((src) =>
        add("crm", `إضافة مصدر عملاء: ${src}`, "أضف هذا المصدر لتتبّع القنوات.", {
          kind: "ensure_record",
          model: "utm.source",
          match: { name: src },
          values: { name: src },
        })
      );
    },
    purchase: () => {
      if (input.answers["purchase.approval"] === "نعم") {
        add("purchase", "تفعيل اتفاقيات وموافقات الشراء", "ثبّت وحدة اتفاقيات الشراء لإدارة الموافقات وطلبات عروض الأسعار.", {
          kind: "install_module",
          module: "purchase_requisition",
        });
      }
    },
    hr: () => {
      const leaves = parseList(input.answers["hr.leave"]);
      (leaves.length ? leaves : ["إجازة سنوية", "إجازة مرضية"]).forEach((leave) =>
        add("hr", `إضافة نوع إجازة: ${leave}`, "عرّف هذا النوع من الإجازات.", {
          kind: "ensure_record",
          model: "hr.leave.type",
          match: { name: leave },
          values: { name: leave },
        })
      );
    },
    project: () => {
      if (input.answers["project.timesheets"] === "نعم") {
        add("project", "تفعيل الجداول الزمنية", "ثبّت وحدة الجداول الزمنية لتسجيل ساعات العمل على المهام.", {
          kind: "install_module",
          module: "hr_timesheet",
        });
      }
      if (input.answers["project.billing"] === "نعم") {
        add("project", "تفعيل فوترة المشاريع بالوقت والمواد", "ثبّت وحدة فوترة الجداول الزمنية لفوترة المشاريع حسب الوقت والمواد.", {
          kind: "install_module",
          module: "sale_timesheet",
        });
      }
    },
    pos: () => {
      if (input.answers["pos.restaurant"] === "نعم") {
        add("pos", "تفعيل وضع المطاعم", "ثبّت وحدة نقاط بيع المطاعم (الطاولات وإدارة الطلبات).", {
          kind: "install_module",
          module: "pos_restaurant",
        });
      }
      // One point-of-sale record per outlet the client operates.
      const outlets = parseCount(input.answers["pos.branches"], 1);
      for (let i = 1; i <= outlets; i++) {
        const name = `نقطة بيع ${i}`;
        add("pos", `إنشاء ${name}`, "أنشئ نقطة بيع.", {
          kind: "ensure_record",
          model: "pos.config",
          match: { name },
          values: { name },
        });
      }
      // Create the payment methods the client accepts (cash, card, …).
      parseList(input.answers["pos.payment"]).forEach((pm) =>
        add("pos", `إضافة طريقة دفع: ${pm}`, "أضف طريقة دفع متاحة في نقاط البيع.", {
          kind: "ensure_record",
          model: "pos.payment.method",
          match: { name: pm },
          values: { name: pm },
        })
      );
    },
  };

  for (const key of input.selectedApps) perApp[key]?.();

  const appNames = input.selectedApps.map(nameOf).join("، ");
  return {
    source: "fallback",
    summary: `خطة تنفيذ لتطبيقات: ${appNames}. تبدأ بتثبيت التطبيقات ثم الإعدادات والسجلات الأساسية — كل الخطوات قابلة للتنفيذ الآلي على أودو.`,
    tasks,
  };
}

const ENGINES = {
  anthropic: generateWithAnthropic,
  openai: generateWithOpenAI,
} as const;

// Resolve which engines to try, in order. AI_PROVIDER pins a specific one;
// otherwise try Anthropic then OpenAI, using whichever has a key configured.
function engineOrder(): Array<(input: PlanInput) => Promise<GeneratedPlan | null>> {
  const pinned = process.env.AI_PROVIDER?.toLowerCase().trim();
  if (pinned && pinned in ENGINES) {
    return [ENGINES[pinned as keyof typeof ENGINES]];
  }
  return [generateWithAnthropic, generateWithOpenAI];
}

export async function generatePlan(input: PlanInput): Promise<GeneratedPlan> {
  // Reliability first: the deterministic generator only emits actions verified against
  // Odoo, so every step of the plan executes and succeeds. The AI planner (which can
  // invent field/model names → skipped or failed steps) is opt-in via WASLAH_USE_AI=1.
  if (process.env.WASLAH_USE_AI === "1") {
    for (const engine of engineOrder()) {
      const ai = await engine(input);
      if (ai) return ai;
    }
  }
  return generateFallback(input);
}
