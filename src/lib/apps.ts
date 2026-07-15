// Catalog of Odoo apps we support in the wizard, each with its own targeted questions.
// Keeping this declarative means the wizard and the plan engine stay in sync from one source.

export type Question = {
  id: string;
  label: string; // Arabic prompt shown to the user
  type: "text" | "textarea" | "select" | "boolean";
  options?: string[];
  placeholder?: string;
};

export type OdooApp = {
  key: string; // stable identifier, matches Odoo module family
  name: string; // Arabic display name
  tagline: string;
  questions: Question[];
};

export const APPS: OdooApp[] = [
  {
    key: "sales",
    name: "المبيعات",
    tagline: "عروض الأسعار وأوامر البيع",
    questions: [
      {
        id: "sales.flow",
        label: "صف دورة البيع لديك بكلماتك — من الطلب حتى الفاتورة.",
        type: "textarea",
        placeholder: "مثال: عرض سعر ← موافقة العميل ← أمر بيع ← تسليم ← فاتورة",
      },
      {
        id: "sales.approval",
        label: "هل تتطلب عروض الأسعار موافقة قبل الإرسال؟",
        type: "boolean",
      },
      {
        id: "sales.teams",
        label: "كم عدد فرق المبيعات؟",
        type: "select",
        options: ["فريق واحد", "2 – 3 فرق", "أكثر من 3"],
      },
    ],
  },
  {
    key: "inventory",
    name: "المخزون",
    tagline: "المستودعات والحركات",
    questions: [
      {
        id: "inventory.warehouses",
        label: "كم مستودعاً تديره؟",
        type: "select",
        options: ["مستودع واحد", "2 – 5", "أكثر من 5"],
      },
      {
        id: "inventory.tracking",
        label: "هل تتبع الأرقام التسلسلية أو أرقام اللوت؟",
        type: "select",
        options: ["لا", "أرقام تسلسلية", "أرقام لوت", "كلاهما"],
      },
      {
        id: "inventory.routes",
        label: "صف مسار البضاعة (استلام، تخزين، شحن).",
        type: "textarea",
      },
    ],
  },
  {
    key: "accounting",
    name: "المحاسبة",
    tagline: "الفواتير والقيود والتقارير",
    questions: [
      {
        id: "accounting.localization",
        label: "ما الدولة لأجل التوطين الضريبي؟",
        type: "text",
        placeholder: "مثال: السعودية",
      },
      {
        id: "accounting.vat",
        label: "هل أنت مسجّل في ضريبة القيمة المضافة؟",
        type: "boolean",
      },
      {
        id: "accounting.fiscalyear",
        label: "متى تبدأ سنتك المالية؟",
        type: "text",
        placeholder: "مثال: يناير",
      },
    ],
  },
  {
    key: "crm",
    name: "إدارة العملاء",
    tagline: "الفرص ومسار المبيعات",
    questions: [
      {
        id: "crm.stages",
        label: "ما مراحل مسار الفرص لديك؟",
        type: "textarea",
        placeholder: "مثال: جديد ← مؤهل ← عرض ← تفاوض ← مغلق",
      },
      {
        id: "crm.sources",
        label: "من أين تأتي العملاء المحتملون؟",
        type: "text",
        placeholder: "مثال: الموقع، المعارض، الإحالات",
      },
    ],
  },
  {
    key: "purchase",
    name: "المشتريات",
    tagline: "طلبات الشراء والموردون",
    questions: [
      {
        id: "purchase.approval",
        label: "هل تحتاج طلبات الشراء موافقة حسب المبلغ؟",
        type: "boolean",
      },
      {
        id: "purchase.flow",
        label: "صف دورة الشراء من الطلب حتى الاستلام.",
        type: "textarea",
      },
    ],
  },
  {
    key: "hr",
    name: "الموارد البشرية",
    tagline: "الموظفون والإجازات",
    questions: [
      {
        id: "hr.headcount",
        label: "كم عدد الموظفين؟",
        type: "text",
        placeholder: "مثال: 45",
      },
      {
        id: "hr.leave",
        label: "صف أنواع الإجازات وسياساتها.",
        type: "textarea",
      },
    ],
  },
];

export function getApp(key: string): OdooApp | undefined {
  return APPS.find((a) => a.key === key);
}
