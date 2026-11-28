// PATIENT-IMPORT-DESIGN §2: the template a clinic fills, right to left, the headers and one example row, then a sheet of
// instructions; the phone and file-number columns are text, so Excel keeps a leading zero.
import writeExcelFile from "write-excel-file/node";
import { EXAMPLE_ROW, HEADERS, MAX_IMPORT_ROWS } from "./import-rows.ts";

const INSTRUCTIONS: [string, string][] = [
  [HEADERS.name, "مطلوب. اسم المريض كما يُكتب في ملفه."],
  [HEADERS.phone, "مطلوب. رقم موبايل المريض أو ولي أمره، بأي صيغة، بالأرقام العربية أو الإنجليزية."],
  [HEADERS.gender, "اختياري: ذكر أو أنثى."],
  [HEADERS.birth, "اختياري: تاريخ بالصيغة يوم/شهر/سنة مثل 15/03/1985، أو العمر بالسنوات مثل 40. يُسجَّل العمر على أنه أول يناير من سنة الميلاد، ويظهر بجانبه «تاريخ ميلاد تقديري» حتى يُدخَل التاريخ الحقيقي."],
  [HEADERS.fileNumber, "اختياري: رقم الملف في النظام القديم، رقمًا صحيحًا. يُحتفظ به إن لم يكن مستخدمًا لمريض آخر، وإلا أُعطي المريض رقمًا جديدًا."],
  [HEADERS.notes, "اختياري: أي ملاحظة تُحفظ كما هي."],
  ["", ""],
  ["قبل الاستيراد", `يُعرض ما سيُضاف وما سيُتخطّى وما فيه خطأ قبل أي حفظ. الحد الأقصى ${MAX_IMPORT_ROWS} صف في الملف الواحد.`],
  ["المكرر", "يُتخطّى الصف إن كان للعيادة مريض مسجَّل بنفس الاسم ونفس رقم الموبايل. وإن اختلف الاسم على رقم معروف أُضيف المريض إلى أسرة ذلك الرقم، وكذلك أفراد الأسرة الذين يشتركون في رقم واحد داخل الملف."],
  ["واتساب", "لا تُسجَّل موافقة على رسائل واتساب لأي مريض مستورد؛ تُطلب في العيادة كالمعتاد."],
  ["صف المثال", "احذف صف المثال أو اتركه؛ لا يُستورد إن بقي كما هو."],
];

const bold = (value: string) => ({ value, fontWeight: "bold" as const });

export async function importTemplate(): Promise<Buffer> {
  const textColumn = (i: number) => i === 1 || i === 4;
  const patients = [
    Object.values(HEADERS).map(bold),
    EXAMPLE_ROW.map((value, i) => ({ type: String, value, ...(textColumn(i) ? { format: "@" } : {}) })),
  ];
  const instructions = [[bold("العمود"), bold("ما يُكتب فيه")], ...INSTRUCTIONS.map(([a, b]) => [{ value: a }, { value: b }])];
  return writeExcelFile([
    { data: patients, sheet: "المرضى", rightToLeft: true, stickyRowsCount: 1, columns: [{ width: 28 }, { width: 18 }, { width: 10 }, { width: 24 }, { width: 18 }, { width: 36 }] },
    { data: instructions, sheet: "التعليمات", rightToLeft: true, columns: [{ width: 24 }, { width: 90 }] },
  ]).toBuffer();
}
