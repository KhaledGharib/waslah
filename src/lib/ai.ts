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

A task MAY include an optional "action" that the platform can execute against Odoo. Omit "action" for anything that cannot be expressed by the shapes below — that task then stays a manual checklist item. Never invent models or fields.
Action shapes (choose exactly one kind):
- {"kind":"ensure_record","model":<one of: crm.stage, crm.team, utm.source, hr.leave.type, hr.department, stock.warehouse, product.category>,"match":{<field>:<value>},"values":{<field>:<value>,...}}  // creates the record only if none matches "match"; include the match fields inside "values" too.
- {"kind":"install_module","module":<technical_name e.g. l10n_sa>}
- {"kind":"set_config_param","key":<string>,"value":<string>}
Only use models from that exact list for ensure_record. Keep "values" to well-known required fields (e.g. crm.stage needs name; stock.warehouse needs name and code; hr.leave.type needs name).`;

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

// Detect a Saudi-Arabia localization answer so we can offer the l10n_sa module.
function isSaudi(text: string | undefined): boolean {
  if (!text) return false;
  return /سعود|السعودية|ksa|saudi|\bsa\b/i.test(text);
}

// Deterministic, rule-based plan used when no API key is configured or the call fails.
// Keeps the product fully functional offline and gives predictable output for tests.
// Where a task maps cleanly to a safe, idempotent Odoo write, it carries an action.
function generateFallback(input: PlanInput): GeneratedPlan {
  const tasks: PlanTask[] = [];
  let n = 0;
  const add = (app: string, title: string, detail: string, action?: ExecutableAction) =>
    tasks.push({ id: `t${++n}`, app, title, detail, done: false, ...(action ? { action } : {}) });

  // Foundational tasks first.
  if (input.selectedApps.includes("accounting")) {
    const country = input.answers["accounting.localization"] || "بلدك";
    // KSA localization is expressible as a module install; other countries stay manual.
    const locAction: ExecutableAction | undefined = isSaudi(country)
      ? { kind: "install_module", module: "l10n_sa" }
      : undefined;
    add("accounting", "تفعيل حزمة التوطين المحاسبي", `ثبّت التوطين الخاص بـ${country} لضبط شجرة الحسابات والضرائب.`, locAction);
    if (input.answers["accounting.vat"] === "نعم") {
      add("accounting", "إعداد ضريبة القيمة المضافة", "عرّف نِسب الضريبة ومواضعها الافتراضية على المبيعات والمشتريات.");
    }
    add("accounting", "ضبط السنة المالية", `اضبط بداية السنة المالية على ${input.answers["accounting.fiscalyear"] || "يناير"}.`);
  }

  const perApp: Record<string, () => void> = {
    sales: () => {
      add("sales", "تكوين خطوط أوامر البيع", "فعّل عروض الأسعار وحوّلها إلى أوامر بيع حسب دورتك.");
      if (input.answers["sales.approval"] === "نعم")
        add("sales", "تفعيل مسار الموافقات", "أضف خطوة موافقة إلزامية قبل إرسال عرض السعر.");
      add("sales", "إعداد فرق المبيعات", `أنشئ الفرق (${input.answers["sales.teams"] || "فريق واحد"}) وعيّن الأعضاء.`);
    },
    inventory: () => {
      // The default Odoo warehouse already uses code "WH"; this action is a safe
      // idempotency demo — it will be skipped rather than creating a duplicate.
      add("inventory", "التحقق من المستودع الرئيسي", `تأكد من وجود مستودع رئيسي (${input.answers["inventory.warehouses"] || "مستودع واحد"}).`, {
        kind: "ensure_record",
        model: "stock.warehouse",
        match: { code: "WH" },
        values: { name: "المستودع الرئيسي", code: "WH" },
      });
      const track = input.answers["inventory.tracking"];
      if (track && track !== "لا") add("inventory", "تفعيل التتبّع", `فعّل تتبّع ${track} على المنتجات المعنية.`);
      add("inventory", "ضبط مسارات الحركة", "اضبط مسارات الاستلام والتخزين والشحن حسب وصفك.");
    },
    crm: () => {
      const stages = parseList(input.answers["crm.stages"]);
      if (stages.length) {
        stages.forEach((stage, i) =>
          add("crm", `إضافة مرحلة: ${stage}`, "أضف هذه المرحلة إلى مسار الفرص.", {
            kind: "ensure_record",
            model: "crm.stage",
            match: { name: stage },
            values: { name: stage, sequence: (i + 1) * 10 },
          })
        );
      } else {
        add("crm", "تخصيص مراحل المسار", "أنشئ مراحل الفرص كما وصفتها في المسار.");
      }
      const sources = parseList(input.answers["crm.sources"]);
      if (sources.length) {
        sources.forEach((src) =>
          add("crm", `إضافة مصدر عملاء: ${src}`, "أضف هذا المصدر لتتبّع أداء القنوات.", {
            kind: "ensure_record",
            model: "utm.source",
            match: { name: src },
            values: { name: src },
          })
        );
      } else {
        add("crm", "تعريف مصادر العملاء", "أضف مصادر العملاء المحتملين لتتبّع الأداء.");
      }
    },
    purchase: () => {
      if (input.answers["purchase.approval"] === "نعم")
        add("purchase", "قواعد موافقة الشراء", "اضبط حدود المبالغ التي تتطلب موافقة.");
      add("purchase", "إعداد دورة الشراء", "كوّن التسلسل من طلب الشراء حتى الاستلام.");
    },
    hr: () => {
      add("hr", "إنشاء الهيكل التنظيمي", `أضف الموظفين (${input.answers["hr.headcount"] || "العدد"}) والأقسام.`);
      const leaves = parseList(input.answers["hr.leave"]);
      if (leaves.length) {
        leaves.forEach((leave) =>
          add("hr", `إضافة نوع إجازة: ${leave}`, "عرّف هذا النوع من الإجازات.", {
            kind: "ensure_record",
            model: "hr.leave.type",
            match: { name: leave },
            values: { name: leave },
          })
        );
      } else {
        add("hr", "تكوين أنواع الإجازات", "عرّف أنواع الإجازات وسياساتها كما وصفت.");
      }
    },
  };

  for (const key of input.selectedApps) perApp[key]?.();

  const appNames = input.selectedApps.map((k) => APPS.find((a) => a.key === k)?.name ?? k).join("، ");
  return {
    source: "fallback",
    summary: `خطة تنفيذ مبدئية لتطبيقات: ${appNames}. رتّبنا المهام بحيث تأتي الأساسات أولاً. راجعها واعتمدها قبل أي تطبيق على أودو.`,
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
  for (const engine of engineOrder()) {
    const ai = await engine(input);
    if (ai) return ai;
  }
  return generateFallback(input);
}
