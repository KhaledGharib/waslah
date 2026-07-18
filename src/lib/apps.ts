// Catalog of Odoo apps we support in the wizard, each with its own targeted questions.
// Keeping this declarative means the wizard and the plan engine stay in sync from one source.

export type Question = {
  id: string;
  label: string; // Arabic prompt shown to the user
  type: "text" | "number" | "textarea" | "select" | "boolean";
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
        type: "number",
        placeholder: "مثال: 2",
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
        type: "number",
        placeholder: "مثال: 3",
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
        type: "number",
        placeholder: "مثال: 45",
      },
      {
        id: "hr.leave",
        label: "صف أنواع الإجازات وسياساتها.",
        type: "textarea",
      },
    ],
  },
  {
    key: "project",
    name: "المشاريع",
    tagline: "المهام والتخطيط والمتابعة",
    questions: [
      {
        id: "project.types",
        label: "ما أنواع المشاريع التي تديرها؟",
        type: "textarea",
        placeholder: "مثال: مشاريع مقاولات، عقود صيانة، مشاريع داخلية",
      },
      {
        id: "project.billing",
        label: "هل تُفوتر المشاريع حسب الوقت والمواد؟",
        type: "boolean",
      },
      {
        id: "project.timesheets",
        label: "هل يسجّل الفريق ساعات العمل على المهام؟",
        type: "boolean",
      },
    ],
  },
  {
    key: "manufacturing",
    name: "التصنيع",
    tagline: "أوامر التصنيع وقوائم المكونات",
    questions: [
      {
        id: "manufacturing.type",
        label: "ما نوع التصنيع لديك؟",
        type: "select",
        options: ["تجميع بسيط", "تصنيع متعدد المراحل", "تصنيع حسب الطلب"],
      },
      {
        id: "manufacturing.bom",
        label: "كم منتجاً له قائمة مكونات (BOM)؟",
        type: "number",
        placeholder: "مثال: 20",
      },
      {
        id: "manufacturing.workcenters",
        label: "هل تستخدم مراكز عمل ومسارات تصنيع؟",
        type: "boolean",
      },
    ],
  },
  {
    key: "pos",
    name: "نقاط البيع",
    tagline: "الكاشير والفروع",
    questions: [
      {
        id: "pos.branches",
        label: "كم نقطة بيع لديك؟",
        type: "number",
        placeholder: "مثال: 3",
      },
      {
        id: "pos.payment",
        label: "ما طرق الدفع المقبولة؟",
        type: "text",
        placeholder: "مثال: نقد، بطاقات، مدى",
      },
      {
        id: "pos.restaurant",
        label: "هل نشاطك مطعم أو مقهى؟",
        type: "boolean",
      },
    ],
  },
  {
    key: "website",
    name: "الموقع الإلكتروني",
    tagline: "الموقع والمتجر الإلكتروني",
    questions: [
      {
        id: "website.purpose",
        label: "ما هدف الموقع؟",
        type: "select",
        options: ["موقع تعريفي", "متجر إلكتروني", "حجوزات ومواعيد"],
      },
      {
        id: "website.languages",
        label: "ما لغات الموقع؟",
        type: "text",
        placeholder: "مثال: العربية والإنجليزية",
      },
    ],
  },
  {
    key: "expenses",
    name: "المصروفات",
    tagline: "مصروفات الموظفين والموافقات",
    questions: [
      {
        id: "expenses.approval",
        label: "هل تتطلب المصروفات موافقة المدير؟",
        type: "boolean",
      },
      {
        id: "expenses.categories",
        label: "ما أبرز فئات المصروفات؟",
        type: "text",
        placeholder: "مثال: تنقّل، ضيافة، أدوات",
      },
    ],
  },
  {
    key: "fleet",
    name: "الأسطول",
    tagline: "المركبات والسائقون والصيانة",
    questions: [
      {
        id: "fleet.vehicles",
        label: "كم مركبة في أسطولك؟",
        type: "number",
        placeholder: "مثال: 12",
      },
      {
        id: "fleet.maintenance",
        label: "هل تريد تتبّع الصيانة الدورية للمركبات؟",
        type: "boolean",
      },
    ],
  },
];

export function getApp(key: string): OdooApp | undefined {
  return APPS.find((a) => a.key === key);
}
