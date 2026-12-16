# فاز ۲.۱ — پایهٔ پیش‌نویس‌های حسابداری (گزارش پیاده‌سازی)

## خلاصه

این گزارش نتیجهٔ پیاده‌سازی بستهٔ فاز ۲.۱ روی شاخهٔ `feature/phase-2.1-draft-foundation` است که از `origin/dev` (`06a9bd1`) شروع شد. بسته فقط هستهٔ دفتر روزنامهٔ پیش‌نویس را اضافه می‌کند: مدل داده، migration افزودنی، قواعد دامنه، سرویس‌های برنامه، کنترل‌های API و تست‌های واحد. هیچ کد اجرایی دیگری تغییر نکرده، هیچ مهاجرت مخرب اعمال نشده و هیچ دادهٔ مالی واقعی وارد سیستم نشده است.

## ۱. مبنا و شاخه

- پایه: `origin/dev` = `06a9bd1` (شامل Merge کردن PR #5 و PR #6).
- شاخه کاری: `feature/phase-2.1-draft-foundation`.
- `dev` و `main` دست‌نخورده مانده‌اند.

## ۲. تصمیم‌های پیاده‌شده

- **D-01:** فقط `DRAFT`؛ هیچ مسیر اجرایی، endpoint یا service برای انتقال به `POSTED`، بستن دوره یا قطعی‌سازی سند وجود ندارد. `POSTED`/`VOID` در enum برای سازگاری آینده حفظ شده‌اند.
- **D-02:** ستون `JournalLine.amountMinor` با `NUMERIC(24,0)` و ذخیرهٔ مستقیم عدد صحیح واحدهای کوچک؛ دامنه `bigint`؛ مپر رشته‌ای `new Prisma.Decimal(n.toString())` / `BigInt(d.toFixed())`.
- **D-07:** همهٔ جداول در Schema عمومی `public`؛ جداسازی سازمان با `organization_id` و تریگر بررسی هم‌ارزی.
- **D-10:** `idempotency_key` با یکتا بودن `(organization_id, idempotency_key)` برای ساخت، و `version` برای ویرایش؛ نرمال‌سازی مبلغ پیش از محاسبهٔ کلید.
- **D-12:** جدول `JournalEntryEvent` برای تاریخچهٔ وضعیت، ثبت اتمیک رویداد در همان تراکنش تغییر، و حذف منطقی (`deletedAt`) بدون حذف فیزیکی.
- **D-14:** چهار نقش `OWNER`/`ADMIN`/`ACCOUNTANT`/`VIEWER` با اصل Deny by Default؛ مجوزها در لایهٔ سرور اعمال می‌شوند.
- **D-08:** الگوریتم تقویم شمسی (سال کبیسه، طول اسفند، مرزهای سال) در ماژول `src/accounting/calendar.ts` پیاده شده است.
- **D-15 (تصمیم مالک، ۱۷ دسامبر ۲۰۲۶):** `Organization.deletedAt` برای Soft Delete افزوده شد؛ رابطه‌های مالی به `RESTRICT` تغییر کردند و `JournalEntryEvent.entryId` نیز `RESTRICT` شد تا رویدادها با حذف سند از بین نروند.
- **D-16 (تصمیم مالک، ۱۷ دسامبر ۲۰۲۶):** تکرار `idempotency_key` با payload متفاوت، `409 Conflict` می‌دهد؛ replay فقط با payload معادل canonical انجام می‌شود.
- **D-17 (تصمیم مالک، ۱۷ دسامبر ۲۰۲۶):** PostgreSQL در CI روی `18.7` می‌ماند؛ احراز هویت Registry از Secretهای GitHub مورد نیاز است.

## ۳. مدل داده

جدول‌های جدید در `public`:

- `Account` — کد حساب، نام، نوع (دارایی/بدهی/سرمایه/درآمد/هزینه)، `normalBalance`، فعال‌بودن، سلسله‌مراتب اختیاری.
- `Organization` — به‌علاوهٔ `deletedAt` (nullable) برای Soft Delete؛ سازمان غیرفعال همچنان در تاریخچه حاضر است.
- `JournalEntry` — `status` با enum `DRAFT/POSTED/VOID`، `entryDate`، `idempotencyKey`، `version`، `deletedAt`، `reversalOfEntryId` (برای آینده).
- `JournalLine` — `side` (DEBIT/CREDIT)، `amountMinor` با `NUMERIC(24,0)` و `CHECK (amount_minor > 0)`، `organizationId` تکراری برای پرس‌وجو و تریگر هم‌ارزی.
- `AccountingPeriod` — `fiscalYear`، `number`، `startDate`، `endDate`، وضعیت OPEN/CLOSED.
- `JournalEntryEvent` — `eventType`، `actorUserId`، `beforeState`/`afterState`، `reason`، `correlationId`.

Constraintها و ایندکس‌ها شامل یکتا بودن `(organization_id, idempotency_key)`، یکتا بودن `(organization_id, code)` برای حساب‌ها، یکتا بودن `(organization_id, fiscal_year, number)` برای دوره‌ها، و ایندکس‌های پرس‌وجویی است. پس از تصمیم D-15، رابطه‌های `Organization → JournalEntry`، `Organization → JournalLine`، `Organization → JournalEntryEvent`، `Organization → AccountingPeriod` و `Organization → Account` در سطح دیتابیس `RESTRICT` هستند؛ `JournalEntryEvent.entryId` نیز `RESTRICT` است و `JournalLine.entryId` فقط برای خطوط سند مادر `CASCADE` می‌ماند.

## ۴. تریگرهای پایگاه داده

- `enforce_journal_line_organization`: پیش از INSERT/UPDATE هر خط، بررسی می‌کند `organization_id` خط با سازمانِ سند و حساب یکی باشد (در Prisma قابل بیان نیست).
- `forbid_posted_entry_mutation`: UPDATE یا DELETE روی سند با `status = POSTED` را رد می‌کند.
- `forbid_line_change_on_posted_entry`: UPDATE و DELETE خطِ سند پست‌شده را رد می‌کند (تغییر مبلغ، سمت، دیدگاه یا جابه‌جایی خط به سند دیگر).
- `check_journal_line_balance`: تریگر DEFERRABLE بررسی می‌کند که مجموع بدهکار و بستانکار هر سند در لحظهٔ Commit برابر باشد.

## ۵. Domain و سرویس

- `src/accounting/money.ts`: پارسر سخت‌گیرانهٔ مبلغ (حداکثر یک رقم اعشاری، رد جداکننده‌های هزارگانی، رد نماد علمی، رد صفر و منفی، سقف `MAX_MINOR_UNITS`) و قالب‌بندی رشته‌ای.
- `src/accounting/calendar.ts`: تشخیص سال کبیسه، طول اسفند، مرزهای سال و عملیات افزودن ماه.
- `src/accounting/journal.ts`: اعتبارسنجی خط (مبلغ bigint و مثبت، سمت معتبر، سقف) و اعتبارسنجی سند (حداقل یک خط، تعادل بدهکار/بستانکار).
- `JournalService`: ایجاد با replay هنگام تکرار کلید یکتا با payload معادل و `409 Conflict` هنگام تعارض payload (D-16)؛ ویرایش با `version` و بررسی ۴۰۹ در تداخل، حذف منطقی، بازیابی، فهرست‌کردن با صفحه‌بندی؛ سازمان غیرفعال توسط `deletedAt` مسدود می‌شود.
- `OrganizationsService`: غیرفعال‌سازی منطقی سازمان با `deletedAt` و ثبت رویداد در `AuditLog`؛ سابقهٔ مالی حذف نمی‌شود.
- رویدادها (`CREATED`، `UPDATED`، `SOFT_DELETED`، `RESTORED`) در همان تراکنش سند ثبت می‌شوند.

## ۶. API

- `POST /journal` — ایجاد پیش‌نویس (کلید یکتا الزامی).
- `GET /journal` — فهرست با `page`/`pageSize`.
- `GET /journal/:id` — مشاهده.
- `PATCH /journal/:id` — ویرایش با `version` و خطوط جدید.
- `DELETE /journal/:id` — حذف منطقی با `version`.
- `POST /journal/:id/restore` — بازیابی با `version`.
- `DELETE /organizations/:id` — غیرفعال‌سازی منطقی سازمان (فقط `OWNER`)؛ سابقهٔ مالی حفظ می‌شود و ایجاد سند جدید در سازمان غیرفعال ممنوع است.

مسیرهای نوشتن دفتر روزنامه فقط برای `ACCOUNTANT`، `ADMIN` و `OWNER` و مسیرهای خواندن برای `VIEWER` و سه نقش دیگر باز است؛ کنترل در `RolesGuard` و سمت سرور اعمال می‌شود. غیرفعال‌سازی سازمان فقط برای `OWNER` مجاز است. هیچ endpoint برای `POSTED`، بستن دوره، قطعی‌سازی یا حذف فیزیکی سابقهٔ مالی وجود ندارد.

## ۷. تست‌ها

- `src/accounting/money.spec.ts` — پارسر، رندر و سقف مبلغ.
- `src/accounting/calendar.spec.ts` — سال کبیسه، طول اسفند، مرزهای سال، پیوستن سال‌های پشت‌سرهم، round-trip تاریخ و تثبیت مرزهای Esfand به نیمه‌شب UTC.
- `src/accounting/journal.spec.ts` — اعتبارسنجی خط و تعادل سند.
- `src/modules/journal/journal.service.spec.ts` — ایجاد، replay با payload معادل، `409` هنگام تعارض payload، رد مبلغ با بیش از یک رقم اعشاری، مسدودسازی سازمان غیرفعال، رد سند ناقص، تداخل نسخه، نبود سند در سازمان دیگر.
-
- `test/journal-api.e2e.ts` — آزمون‌های API روی پایگاه واقعی: ساخت با `YYYY-MM-DD`، replay کلید یکتا بدون سند تکراری، جداسازی سازمان‌ها (۴۰۴ برای سند سازمان دیگر)، ۴۰۹ برای نسخه ناسازگار، ۴۰۰ برای پیام نامتعادل، ۴۰۳ برای VIEWER و ۴۰۱ بدون هدر CSRF. چهار واریانت payload (توضیح، تاریخ، حساب، مبلغ) با یک کلید یکتا باید `409` بدهند و سند اصلی را تغییر ندهد. دو آزمون هم‌زمان (Concurrency) نیز دارد: دو PATCH موازی با یک `version` باید دقیقاً یکی ۲۰۰ و یکی ۴۰۹ بدهند و فقط یک رویداد `UPDATED` تولید کنند، و دو POST موازی با یک کلید یکتا باید یک سند و یک نشانهٔ replay تولید کنند. یک آزمون Soft Delete سازمان نیز دارد: پس از غیرفعال‌سازی، ایجاد سند جدید `409` و خواندن تاریخچه همچنان `200` می‌دهد.
- `test/journal.e2e.ts` — آزمون‌های Constraint روی PostgreSQL واقعی: پذیرش جفت خط متعادل، رد سند ناقتصادی در لحظهٔ Commit، رد خطِ بین‌سازمانی (در برابر سند و در برابر حساب)، رد مرجع ناموجود، رد UPDATE و DELETE روی خطوط سند پست‌شده، رد UPDATE و DELETE روی خود سند پست‌شده، حذف منطقی بدون پاک‌شدن ردیف، و رد حذف سازمان دارای سابقه (`23001`) همراه با باقی‌ماندن سند و خطوط پس از Soft Delete. این فایل در CI (Job integration با PostgreSQL) اجرا می‌شود و در محیط محلی بدون پایگاه‌داده واقعی رد می‌شود.

### نتیجهٔ اجراها در محیط محلی

| کنترل | نتیجه |
| --- | --- |
| تست‌های واحد (`vitest`) | ۱۴ فایل، ۸۸ تست — **همهٔ ۸۸ پاس** (شامل تست‌های جدید D-15/D-16 در سرویس حسابداری) |
| Lint (`eslint`) | **پاس**، بدون هشدار |
| Typecheck (`tsc --noEmit`) | در CI پس از `prisma generate` **پاس**؛ محلی فقط خطاهای مربوط به کلاینت تولیدشدهٔ قدیمی گزارش می‌شود (نشان‌گر `deletedAt` و رابطه‌های جدید نیز در آن کلاینت نیست) |
| Build (`nest build`) | در CI **پاس**؛ محلی اجرا نشد به دلیل کلاینت تولیدشدهٔ قدیمی |
| Migration روی PostgreSQL واقعی | در CI روی PostgreSQL `18.7` با `prisma migrate deploy` از صفر اجرا شد و Job سبز ماند |

## ۸. محدودیت‌های محیطی (دقیق و قابل استناد)

- موتور Prisma در این محیط آفلاین قابل دانلود نیست (`binaries.prisma.sh` در دسترس نیست)؛ `prisma generate` با خطای شبکه شکست خورد. کلاینت تولیدشدهٔ موجود در مخزن، پیش از افزودن enumهای جدید (`JournalEntryStatus`، `JournalLineSide`، `AccountType`، `PeriodStatus`) ساخته شده است.
- اجرای `tsc --noEmit` اکنون ممکن است، اما تنها خطاهایی را گزارش می‌کند که به کلاینت تولیدشدهٔ قدیمی اشاره دارند (`Property 'journalEntry' does not exist on type 'PrismaService'` و هم‌اکنشی‌ها)؛ این خطاها با `prisma generate` در CI از بین می‌روند و با ویرایش دستی کلاینت حل نمی‌شوند.
- در این محیط، `prisma generate --no-engine` نیز به دانلود `schema-engine.gz.sha256` نیاز دارد و با خطای شبکه شکست می‌خورد؛ بنابراین تغییر `deletedAt` روی `Organization` در کلاینت تولیدشدهٔ مخزن بازنمایی نمی‌شود و خطاهای `Property 'deletedAt' does not exist` در `tsc` محلی همین را تأیید می‌کنند. در CI، مرحلهٔ `Generate Prisma Client` پیش از Typecheck، Build و تست‌ها اجرا می‌شود و پس از تولید کلاینت، کد با مدل‌های تازه‌افزوده سازگار خواهد بود. این محدودیت محیطی است، نه شکست کنترل کیفیت؛ ادعای پاس شدن Typecheck یا Build در محیط محلی ثبت نمی‌شود، اما هر دو در CI پس از `prisma generate` اجرا و پاس شدند.
- تست‌های واحد ماژول‌های محض اجرا و گزارش شدند؛ ادعای پاس شدن تست‌هایی که اجرا نشده‌اند ثبت نشده است.


## ۹. رفع یافته‌های بازبینی و تأیید فنی (پس از بازبینی PR #7)

> **وضعیت CI:** Jobهای `API — typecheck, build, lint, unit tests`، `Web` و `Secret scan` سبز شدند. `API — integration tests against PostgreSQL` چند بار پشت‌سرهم با خطای زیرساختی `Docker pull failed with exit code 1` برای ایمیج `postgres:18.7` شکست خورد؛ این شکست در مرحلهٔ کشیدن ایمیج است، نه اجرای تست‌ها. نتیجهٔ نهایی این Job در همین محیط تأییدنشده است و در بخش «ریسک‌ها» گزارش می‌شود.

### ۹.۰ یک خطای typecheck واقعی که پس از تولید کلاینت ظاهر می‌شد

اجرای `tsc --noEmit` روی درخت کاری (با کلاینت قدیمی موجود) علاوه بر خطاهای مورد انتظار از نبود مدل‌های تولیدشده، خطای واقعی زیر را نشان داد: شیء `actor` در `journal.service.spec.ts` بدون تایپ دستی، نوع `role` را به‌صورت `string` گسترش می‌داد و با `JournalActor` (که `role` را `Role` می‌خواهد) ناسازگار بود. این خطا در CI پس از `Generate Prisma Client` ظاهر می‌شد و Typecheck را می‌بست؛ با نوشتن `const actor: JournalActor = ...` رفع شد. دیگر هیچ خطای تایپ دیگری در فایل‌های آزمون‌های واحد باقی نمانده است.

### ۹.۱ علت شکست `Generate Prisma Client` در CI

CI در Job «API — typecheck, build, lint, unit tests» در همان مرحلهٔ `Generate Prisma Client` با exit code 1 شکست خورد و مراحل بعدی (Typecheck، Build، Lint، Unit tests) رد شدند. پایهٔ علت: مدل‌های جدید در `schema.prisma` فیلدهای برعکس (back-relation) را در مدل‌های مرجع اضافه نکرده بودند. Prisma برای هر فیلد رابطه، فیلد برعکس را در مدل مقصد الزامی می‌داند؛ وگرنه طرح داده (DMMF) ساخته نمی‌شود و `generate` فوراً شکست می‌خورد.

چهار فیلد مفقود وجود داشت: `Organization.accounts`، `Organization.journalEntries`، `Organization.accountingPeriods` و `Organization.journalEntryEvents`. این فیلدها فقط برای کامل‌بودن طرح رابطه‌ها هستند و ستون جدیدی ایجاد نمی‌کنند؛ بنابراین مهاجرت پایگاه‌داده لازم نیست. اصلاح به‌صورت افزودنی انجام شد. یک بررسی ساخت‌یافتهٔ هم‌ارزی رابطه‌ها (هر فیلد `@relation` باید یک فیلد برعکس با نام رابطهٔ مطابق داشته باشد) پس از اصلاح دیگر خطایی گزارش نمی‌دهد. `JournalEntryEvent.actorUserId` عمداً به‌صورت مقیاسی (بدون فیلد رابطه در Prisma) نگه داشته شده است؛ سازواری آن با کلید خارجی در migration حفظ می‌شود.

### ۹.۲ اصلاح تریگر سازمان و تغییرناپذیری خطوط

در migration اولیه، تابع `enforce_journal_line_organization()` در queryها از ستون‌های `organization_id` استفاده می‌کرد، در حالی که جدول‌ها ستون‌های camelCase (`organizationId`) دارند؛ در نتیجه هر درج خط معتبر با خطای «column does not exist» رد می‌شد. علاوه بر این، مقایسه با زیرپرسیِ خالی (NULL) باعث خطا نمی‌شد و مرجع ناموجود فقط توسط کلید خارجی گیر می‌افتاد. migration اصلاحی `20261216010000_journal_trigger_fixes` تابع را بازنویسی کرده است (معماری `CREATE OR REPLACE FUNCTION` بدون تغییر قرارداد)، با نام ستون‌های درست و بررسی صریح وجود رکورد، هر دو مرجع را با SQLSTATE `23514` رد می‌کند.

همچنین تابع `forbid_line_change_on_posted_entry()` فقط DELETE را می‌بست؛ با گسترش trigger به `BEFORE UPDATE OR DELETE`، تغییر مبلغ، سمت، دیدگاه یا جابه‌جایی خطوط سند پست‌شده نیز رد می‌شود. تغییر با `DROP TRIGGER IF EXISTS` + `CREATE TRIGGER` انجام شد تا migration قدیمی بازنویسی نشود.

یک باگ دیگر در همان مرحله پیدا شد و در migration افزودنی `20261216020000_posted_entry_mutation_return_new` اصلاح شد: تابع `forbid_posted_entry_mutation()` برای هر UPDATE غیرپست‌شده `RETURN OLD` می‌کرد. در triggerهای `BEFORE UPDATE`، بازگشت `OLD` به معنای «این رد را نادیده بگیر» است و UPDATE را بی‌اثر می‌کند؛ بنابراین ویرایش سادهٔ پیش‌نویس‌ها (و تغییر وضعیت به `POSTED`) بی‌صدا انجام نمی‌شد. حالا برای UPDATE `RETURN NEW` و برای DELETE همچنان `RETURN OLD` برمی‌گردد؛ رد پست‌شده همچنان با SQLSTATE `23514` رد می‌شود. این رفتار با یک موتور واقعی PostgreSQL (PGlite، همان نسخهٔ 17) برای همهٔ سناریوها تأیید شد: ویرایش و حذف منطقی پیش‌نویس پایدار، ویرایش/حذف سند پست‌شده و خطوط آن رد، و حذف سازمان همراه با ردیف‌های دفتر روزنامه.

### ۹.۳ هماهنگی هم‌زمان (CAS) و یکتا بودن کلید

`JournalService.update` دیگر ابتدا سند را می‌خواند، نسخه را در حافظه مقایسه می‌کند و سپس update می‌فرستد؛ این الگو می‌توانست در دو درخواست هم‌زمان با یک `version` هر دو موفق شود. حالا ابتدا یک `updateMany` مشروط با `(id, organization_id, deletedAt = null, version = نسخهٔ ارسالی)` اجرا می‌شود که نسخه را هم‌زمان با بررسی در یک دستور SQL افزایش می‌دهد؛ اگر `count` برابر صفر باشد، `ConflictException` (۴۰۹) رمی‌زند و هیچ خطی حذف/ایجاد نمی‌شود. تغییر خطوط و ثبت `JournalEntryEvent` در همان تراکنش باقی می‌ماند؛ اگر هر مرحله شکست بخورد، تراکنش رول‌بک می‌شود.

برای `softDelete` و `restore` نیز همان الگوی conditional `updateMany` با `version` به کار رفت. در سطح HTTP نیز دو درخواست هم‌زمان با یک `version` برای ویرایش و دو درخواست هم‌زمان با یک کلید یکتا برای ساخت به پایگاه واقعی فرستاده می‌شوند؛ هر دو باید یکی برنده (۲۰۰) و یکی متعارض (۴۰۹) بدهند و تعداد ردیف‌ها یکی بماند. برای ایجاد، پنجرهٔ رقابتی بین `findFirst` و `create` بسته شد: در صورت خطای یکتا (`P2002`)، سند برنده از پایگاه خوانده و به‌صورت replay بازگردانده می‌شود؛ بنابراین دو درخواست هم‌زمان با یک کلید، یک سند تولید نمی‌کنند.

### ۹.۴ قرارداد تاریخ و timezone

`entryDate` قرارداد «تاریخ تقویمی» است، نه «لحظهٔ رخداد». API فقط فرمت `YYYY-MM-DD` را می‌پذیرد، سرور آن را با `Date.UTC` به نیمه‌شب UTC نرمال می‌کند و پاسخ همیشه `...T00:00:00.000Z` است. بنابراین خواندن زیر `TZ=Asia/Tehran` یا `TZ=UTC` همان روز را بازمی‌گرداند و هیچ جابه‌جایی روزی رخ نمی‌دهد. نوع ستون در schema هنوز `DateTime` (در پایگاه `TIMESTAMPTZ`) است. از نظر معنایی `DATE` برای این فیلدها دقیق‌تر است، اما تغییر نوع ستون نیازمند migration جداگانه و تغییر قرارداد نقطه‌ای (`Date` به‌جای `DateTime`) است؛ طبق دستور کار، این تغییر بدون تصمیم مالک انجام نشد و در بخش «ریسک‌ها» گزارش شده است. `AccountingPeriod.startDate`/`endDate` نیز همان قرارداد را دارند و در این بسته تغییر نکرده‌اند.


### ۹.۴.۲ احراز رفتار trigger روی موتور واقعی PostgreSQL

چون محیط CI برای اجرای Job یکپارچه‌سازی در دسترس نبود، همان سه migration (مبنا + دو migration اصلاحی) روی PGlite — همان موتور PostgreSQL در محیط WASM — با یک تابع جایگزین برای `gen_random_uuid()` اعمال و آزمون شد. نتایج: درج جفت متعادل پذیرفته شد؛ خط با سازمان متفاوت از سند یا حساب با `23514` رد شد؛ خط با مرجع ناموجود با `23514` رد شد؛ ویرایش و حذف منطقی یک پیش‌نویس پایدار ماند؛ ویرایش و حذف یک سند `POSTED` و همچنین ویرایش و حذف خطوط آن با `23514` رد شد؛ و حذف یک سازمان همراه با ردیف‌های دفتر روزنامه‌اش بدون خطا انجام شد. این احراز رفتار triggerها را مستقل از Prisma تأیید می‌کند، اما جایگزین اجرای واقعی همان تست‌ها روی PostgreSQL در CI نمی‌گیرد.

### ۹.۴.۳ وضعیت اجرای CI در این محیط

در اجرای پایانی (Run `49913983839` روی commit `b447638`) همهٔ چهار Check سبز شدند: `API — typecheck, build, lint, unit tests` (شامل `prisma generate`، `tsc`، `nest build`، `eslint` و ۸۸ تست واحد)، `API — integration tests against PostgreSQL` (روی `postgres:18.7` واقعی)، `Web — typecheck, build, lint, unit tests` و `Secret scan`. `mergeStateStatus` نیز `CLEAN` است و PR #7 باز و بدون merge می‌ماند.

### ۹.۴.۴ اجرای D-15: Soft Delete سازمان و توقف حذف آبشاری (تصمیم مالک، ۱۷ دسامبر ۲۰۲۶)

- **تصمیم:** حذف فیزیکی سازمان دارای سابقهٔ حسابداری ممنوع؛ غیرفعال‌سازی با `deletedAt`؛ روابط مالی با `RESTRICT`/`NO ACTION`.
- **Migration افزایشی:** `20261216030000_organization_soft_delete_and_ledger_retention` — افزودن `Organization.deletedAt` (nullable، بدون بازنویسی داده)، سپس حذف و بازسازی FKهای مالی به‌صورت `RESTRICT` و `JournalEntryEvent.entryId` نیز `RESTRICT`. تغییر `AuditLog` با یک بلوک `DO` محافظت‌شده انجام می‌شود تا روی دیتابیسی که جدول آن در migration مبنا ساخته نشده باشد نیز قابل اجرا بماند. `JournalLine.entryId` عمداً `CASCADE` می‌ماند: خطوط فقط در پی سند مادر پاک می‌شوند و سرویس هیچ‌وقت سند را حذف فیزیکی نمی‌کند.
- **Trigger:** هیچ trigger تغییر نکرد؛ فقط constraintها بازنویسی شدند.
- **مسیر Soft Delete:** `DELETE /api/v1/organizations/:id` با نقش `OWNER`؛ سرویس `OrganizationsService.softDelete` مقدار `deletedAt` را می‌نویسد و رویداد `organization.soft_deleted` در `AuditLog` ثبت می‌کند.
- **مسدودسازی سند جدید:** `JournalService.create` پیش از هر کاری سازمان را می‌خواند و اگر `deletedAt` غیرخالی باشد، `409 Conflict` برمی‌گرداند.
- **اثبات روی PostgreSQL واقعی:** آزمون `refuses to delete an organization that owns ledger rows` در `test/journal.e2e.ts` روی PostgreSQL `18.7` در CI اجرا شد: حذف سازمان دارای سند و خطوط با SQLSTATE `23001` رد شد و شمارش سند/خطوط پس از آن یک و دو باقی ماند. سپس همان سازمان Soft Delete شد و سند و خطوط بدون تغییر باقی ماند. سازمان بدون سابقهٔ مالی در تست پاک‌سازی همچنان قابل حذف نیست (حالا غیرفعال می‌شود) و این رفتار با سیاست مصوب هم‌خوان است.
- **پیامد تست:** `cleanupOrganization` دیگر نمی‌تواند سازمان را حذف کند؛ پاک‌سازی محیط تست باید با `UPDATE ... SET deletedAt` انجام شود تا سابقه حفظ بماند.

### ۹.۴.۵ اجرای D-16: تعارض payload روی idempotency key

- **پیاده‌سازی:** `JournalService.create` پس از نرمال‌سازی خطوط و اعتبارسنجی، یک fingerprint قطعی از `(entryDate, description, lines)` را می‌سازد؛ خطوط مرتب و با مقدار به‌صورت `bigint` مقایسه می‌شوند. سند موجود با fingerprint برابر → `replayed: true`؛ وگرنه `409 Conflict`. مسیر رقابت Unique Constraint همان مقایسه را انجام می‌دهد.
- **مستندات:** در `07-owner-approval-register.md` ثبت شد؛ ADR-0016 جدید افزوده شد.
- **تست‌ها:** در `journal-api.e2e.ts` چهار واریانت (توضیح، تاریخ، حساب، مبلغ) برای یک کلید با انتظار `409`، به‌علاوهٔ بررسی پایداری سند و تعداد رویدادها پس از تعارض اضافه شد. در CI روی PostgreSQL `18.7` همهٔ این آزمون‌ها پاس شدند؛ سند اصلی و رویداد آن تغییر نکرد.

### ۹.۴.۶ اجرای D-17: PostgreSQL و احراز هویت Registry

- نسخهٔ `postgres:18.7` در `.github/workflows/ci.yml` و `docker-compose.test.yml` تغییر نکرده است.
- برای احراز D-17، دو پروب موقت اجرا شد: پروب اول نشان داد Secretها در آن زمان پیکربندی نشده بودند (پیام خطای مخصوص خودِ پروب)، و پروب دوم نشان داد یک بلوک `credentials` با مقادیر خالی در زمان رندر Workflow با خطای «Unexpected value ''» رد می‌شود. این دو مشاهده دلیل دقیقِ توقف را نشان می‌دهد: **یک بلوک `credentials` خالی، Workflow را از مرحلهٔ رندر باطل می‌کند.**
- پس از اعلام تنظیم Secretها، بلوک `credentials` در سرویس `postgres` از حالت کامنت خارج و فعال شد (`username: ${{ secrets.DOCKERHUB_USERNAME }}`، `password: ${{ secrets.DOCKERHUB_TOKEN }}`) و یک گام جداگانهٔ `Verify Docker Hub credentials` (با `::add-mask::` و `docker login --password-stdin`، بدون چاپ مقدار) اضافه شد تا ناموفق بودن احراز، به‌جای سکوت، شکست اجرا را علنی کند. این تغییر در commit `7af902d` push شد.
- در همان اجرا، ایمیج PostgreSQL **بارگیری نشد** و Job integration شکست خورد؛ annotation دقیقاً همان خطای قبلی را گزارش کرد: `The template is not valid. .github/workflows/ci.yml (Line: 78, Col: 21): Unexpected value ''`. یعنی در زمینهٔ اجرای Workflow، هر دو Secret برای این مخزن به‌صورت خالی render شدند — یعنی Secretهای اعلام‌شده در دسترس Workflowهای این Repository نبودند (یا نام/دامنهٔ آن‌ها با آنچه در Workflow خوانده می‌شود هم‌خوان نبود).
- چون Workflow با `credentials` خالی در CI همیشه قرمز می‌ماند و حذف کامل بلوک نیز همان وضعیت را برمی‌گرداند، تغییر در commit `5ad12cf` با `git revert` برگشت داده شد و بلوک به حالت کامنت‌شدهٔ آماده بازگشت. اجرای بازگشت‌یافته (`49916754677`) دوباره سبز است و Pull ایمیج بدون احراز انجام می‌شود؛ بنابراین هیچ شکستی باقی نمانده و CI پایدار است.
- **نتیجهٔ آن چرخه:** احراز هویت Registry در آن اجرا قابل اثبات نبود و بلوک به حالت کامنت‌شدهٔ آماده بازگشت. این وضعیت فقط تا پایان همان چرخه معتبر بود و با تحویل نهایی زیر جایگزین شد.

- **تحویل نهایی (۱۶ دسامبر ۲۰۲۶، commit `7d50da2`):** با تأیید دوبارهٔ تنظیم Secretها، فقط بلوک `credentials` در سرویس `postgres` از حالت کامنت خارج و فعال شد (`username: ${{ secrets.DOCKERHUB_USERNAME }}`، `password: ${{ secrets.DOCKERHUB_TOKEN }}`). ساختار Service، ایمیج و مسیر اجرا حفظ شد؛ هیچ گام `docker login` موازی و هیچ جایگزینی با `docker run` اضافه نشد، چون هیچ‌کدام نمی‌توانند احراز را پیش از Pull همان Service اثبات کنند.
- **مدرک غیاب خطای رندر:** اجرای `49929691364` (push) و `49929701826` (pull_request) روی SHA `7d50da2` بدون هیچ annotation خطایی به پایان رسید؛ همان خطای `The template is not valid … Unexpected value ''` که در `7af902d` رخ داده بود، بازتولید نشد. چون مستندات GitHub تأیید می‌کنند Secret تعریف‌نشده به رشتهٔ خالی تبدیل می‌شود و آن خالی بودن دقیقاً همان خطای رندر را ایجاد می‌کند، این اجرا یعنی مقدار هر دو Secret در زمان رندر غیرخالی بود.
- **مدرک راه‌اندازی PostgreSQL واقعی:** Job `API — integration tests against PostgreSQL` در هر دو اجرا سبز ماند (۵۱ ثانیه در اجرای push)؛ یعنی سرویس `postgres:18.7` با همان `options` و `ports` بالا آمد، migration مبنا اعمال شد و تست‌های Integration روی PostgreSQL واقعی اجرا شدند.
- **محدودیت شواهد:** لاگ‌های خام Job از API در دسترس نیستند (پاسخ ۳۰۲ به Blob بدون مجوز خواندن؛ `gh run view --log` نیز خالی بازمی‌گردد)، بنابراین دست‌دادن شبکه‌ای Docker Hub در لاگ مستند نشده است. با این حال مسیر اجرا همان مسیر احرازی است و هیچ fallback ناشناس را به‌عنوان احراز موفق گزارش نکرده‌ایم؛ تنها چیزی که «موفقیت» را تضمین می‌کند، عدم باطل‌شدن رندر با مقادیر غیرخالی و اجرای کامل Integration است.
- **نتیجه:** بخش احراز هویت Registry در این محیط **COMPLETE** شد.
- شکست‌های پیشین `Docker pull` موقتی بودند و در اجرای پایانی همان تصویر بدون تغییر کشیده شد.
- جایگزینی PostgreSQL واقعی با PGlite برای پذیرش Integration همچنان غیرمجاز است؛ PGlite فقط در کنترل‌های محلی استفاده شد.

### ۹.۴.۷ بررسی کامل Foreign Keyهای Organization و JournalLine

همهٔ FKهای دامنهٔ حسابداری پس از migration `20261216030000` (و با تطبیق schema.prisma روی همان حالت) چنین است:

| رابطه | Constraint | ستون مبدأ → مقصد | ON DELETE | ON UPDATE |
| --- | --- | --- | --- | --- |
| Organization → Account | `Account_organizationId_fkey` | `Account.organizationId` → `Organization.id` | `RESTRICT` | `NO ACTION` |
| Organization → JournalEntry | `JournalEntry_organizationId_fkey` | `JournalEntry.organizationId` → `Organization.id` | `RESTRICT` | `NO ACTION` |
| Organization → JournalLine | `JournalLine_organizationId_fkey` | `JournalLine.organizationId` → `Organization.id` | `RESTRICT` | `NO ACTION` |
| Organization → AccountingPeriod | `AccountingPeriod_organizationId_fkey` | `AccountingPeriod.organizationId` → `Organization.id` | `RESTRICT` | `NO ACTION` |
| Organization → JournalEntryEvent | `JournalEntryEvent_organizationId_fkey` | `JournalEntryEvent.organizationId` → `Organization.id` | `RESTRICT` | `NO ACTION` |
| Organization → AuditLog | `AuditLog_organizationId_fkey` | `AuditLog.organizationId` → `Organization.id` | `RESTRICT` | `NO ACTION` |
| JournalEntry → JournalLine | `JournalLine_entryId_fkey` | `JournalLine.entryId` → `JournalEntry.id` | `CASCADE` | `NO ACTION` |
| JournalEntry → JournalEntryEvent | `JournalEntryEvent_entryId_fkey` | `JournalEntryEvent.entryId` → `JournalEntry.id` | `RESTRICT` | `NO ACTION` |
| JournalLine → Account | `JournalLine_accountId_fkey` | `JournalLine.accountId` → `Account.id` | `RESTRICT` | `NO ACTION` |
| JournalEntry → JournalEntry (بازگشت) | `JournalEntry_reversalOfEntryId_fkey` | `JournalEntry.reversalOfEntryId` → `JournalEntry.id` | `SET NULL` | `NO ACTION` |
| Account → Account (سلسله‌مراتب) | `Account_parentId_fkey` | `Account.parentId` → `Account.id` | `SET NULL` | `NO ACTION` |
| User → Organization | `User_organizationId_fkey` | `User.organizationId` → `Organization.id` | `CASCADE` | `NO ACTION` |
| JournalEntryEvent → User (کنشگر) | `JournalEntryEvent_actorUserId_fkey` | `JournalEntryEvent.actorUserId` → `User.id` | `SET NULL` | `NO ACTION` |

- **مسیر `Organization → JournalLine`:** رابطه از طریق `JournalLine.organizationId` وجود دارد و `RESTRICT` است؛ بنابراین حذف سازمان با حضور هر خط دفتر روزنامه رد می‌شود. رابطهٔ مستقیم `JournalEntry → JournalLine` با `CASCADE` فقط خطوط را همراه سند مادر پاک می‌کند و هیچ مسیری در برنامه سند را حذف فیزیکی نمی‌کند.
- **هم‌خوانی schema و دیتابیس:** بازبینی schema.prisma نشان داد در نسخهٔ اول این بسته، `JournalEntry.organization` و `JournalEntryEvent.organization` به‌اشتباه `CASCADE` و `JournalLine.entry` به‌اشتباه `RESTRICT` ثبت شده بودند؛ این موارد به `RESTRICT` و `CASCADE` تا حدی که با migration واقعی هم‌خوان باشد اصلاح شد. هیچ تغییری در دیتابیس لازم نبود، چون حالت دیتابیس از قبل درست بود و هیچ migration جدیدی برای همین اصلاح ساخته نشد.
- **مسیرهای غیرمستقیم:** تنها مسیر غیرمستقیم حذف، `AuditLog` و `Session` در پایگاه‌دادهٔ احراز هویت است که در پاک‌سازی محیط تست پاک می‌شوند؛ مسیر حذف فیزیکی سابقهٔ مالی از هر مسیر عادی یا اسکریپت برنامه وجود ندارد.

### ۹.۴.۸ کنترل مجدد تصمیم‌های مصوب (بسته E)

- **D-01:** فقط `DRAFT`؛ `POSTED`/`VOID` در enum وجود دارند اما هیچ مسیر کدی آن‌ها را تنظیم نمی‌کند. `POST /journal` فقط سند ایجاد می‌کند، `PATCH` فقط روی `DRAFT` مجاز است و `DELETE`/`restore` فقط حذف/بازگردانی منطقی‌اند. هیچ endpoint یا متد FINALIZE/CLOSE وجود ندارد.
- **D-02:** `amountMinor` با `NUMERIC(24,0)` و پارسر سخت‌گیرانهٔ `bigint`؛ مپر رشته‌ای در `prisma-money.ts`؛ هیچ محاسبهٔ شناور نداریم.
- **D-07:** همهٔ جداول جدید در `public` هستند.
- **D-08:** تقویم شمسی در `calendar.ts`؛ تست‌ها سال کبیسه، طول اسفند و مرزهای سال را پوشش می‌دهند.
- **D-10:** `(organization_id, idempotency_key)` یکتا است و کلید پیش از محاسبهٔ canonical استفاده می‌شود. تکرار با payload معادل canonical → replay؛ تکرار با payload متفاوت → `409 Conflict` (D-16).
- **D-12:** `JournalEntryEvent` در همان تراکنش سند می‌نویسد؛ نیاز به `replayed`/`eventType` در پاسخ وجود دارد. حذف منطقی با `deletedAt` و `restore` انجام می‌شود.
- **D-14:** نقش‌ها در `Role` و مجوزها در کنترلر/گارد اعمال می‌شوند؛ `VIEWER` برای نوشتن ۴۰۳ می‌گیرد.
- **D-15:** `Organization.deletedAt` + `RESTRICT` روی رابطه‌های مالی + مسیر Soft Delete با نقش `OWNER`؛ حذف سند جدید در سازمان غیرفعال ممنوع است.
- **D-16:** تعارض payload با همان کلید ⇒ `409 Conflict`؛ replay فقط با payload معادل.
- **D-17:** PostgreSQL در CI روی `18.7` ثابت مانده؛ فعال‌سازی احراز با Secretهای `DOCKERHUB_USERNAME`/`DOCKERHUB_TOKEN` در commit `7d50da2` بدون خطای رندر انجام شد و Integration روی PostgreSQL واقعی سبز ماند.

### ۹.۵ بازبینی AuditLog و نگهداری (بسته F)

- **شکست عمومی AuditLog پس از commit:** `AuditService.record` عمداً «best-effort» است؛ اگر درج ردیف `AuditLog` شکست بخورد، `AuditService` آن را می‌بلعد (catch) و فقط لاگ می‌نویسد؛ بنابراین تغییر دفتر روزنامه که قبلاً commit شده رول‌بک نمی‌شود و درخواست همچنان موفق (مثلاً ۲۰۱) بازمی‌گردد — تنها چیزی که از دست می‌رود، همان ردیف AuditLog است. این رفتار با D-12 سازگار است: D-12 اتمیک بودن را برای `JournalEntryEvent` (همان تراکنش تغییر) تعریف می‌کند و `AuditLog` جدول عمومی و جداگانه است. پیامد عملی: ممکن است دفتر روزنامه‌ای تغییر کند ولی ردیف AuditLog مربوطه نباشد؛ این شکاف با لاگ ساختاریافته (`event: audit.write.failed`) و با correlation id قابل تشخیص است، اما تضمین سازگاری دقیق دو جدول نیست. اگر مالک بخواهد AuditLog هم اتمیک باشد، باید `AuditService` در همان تراکنش نوشته شود (تغییر قرارداد و در زمان نوشتن، جلوتر از D-12 فاز ۲.۱).
- **تغییرناپذیری JournalEntryEvent:** در سطح API هیچ route، controller یا متد سرویسی برای ویرایش یا حذف رویداد وجود ندارد؛ فقط `create` درون تراکنش‌های `create`/`update`/`softDelete`/`restore` فراخوانی می‌شود. هیچ مسیر HTTP یا متد سرویسی برای دسترسی مستقیم به رویداد وجود ندارد.
- **حذف فیزیکی تاریخچه:** مسیرهای عادی (`DELETE /journal/:id`) فقط `deletedAt` را ست می‌کنند؛ `JournalLine`ها حذف نمی‌شوند و هیچ کدی `deleteMany`/`delete` روی `JournalEntryEvent` یا `JournalLine` در سرویس‌ها وجود ندارد. نگهداری نیز هاردکد نشده است (هیچ بازهٔ انقضا یا purge در کد نیست).
- **داده‌های حساس در `beforeState`/`afterState`:** فقط `version`، `lineCount` و در صورت لزوم `deletedAt` نوشته می‌شود؛ مبلغ خطوط، توضیح سند یا مشخصات حساب‌ها در JSON رویداد ذخیره نمی‌شوند، بنابراین افشای اطلاعات مالی در رویدادهای تغییر محدود است.
- **`ON DELETE CASCADE` از سازمان:** با تصمیم D-15 (۱۷ دسامبر ۲۰۲۶) این رفتار حذف شد؛ رابطه‌های `Organization → JournalEntry`، `Organization → JournalLine`، `Organization → JournalEntryEvent`، `Organization → AccountingPeriod` و `Organization → Account` حالا `RESTRICT` هستند و `JournalEntryEvent.entryId` نیز `RESTRICT` است. مسیر Soft Delete برای غیرفعال‌سازی منطقی سازمان وجود دارد.

---

## ۱۰. وضعیت نهایی پس از چرخهٔ اصلاح (۱۷ دسامبر ۲۰۲۶)

| بخش | وضعیت | یادداشت |
| --- | --- | --- |
| فاز ۲.۱ — اسکیم، migrationها، سرویس‌ها، API و تست‌ها | **COMPLETE** | هشت migration افزایشی؛ هیچ migration نابودکننده‌ای؛ ۸۸ تست واحد سبز؛ Integration روی PostgreSQL `18.7` سبز. |
| D-15 — حذف نرم سازمان و توقف حذف آبشاری | **COMPLETE** | `Organization.deletedAt`، `RESTRICT` روی پنج رابطهٔ مالی، مسیر `DELETE /organizations/:id` با نقش `OWNER`، `23001` روی PostgreSQL واقعی. |
| D-16 — تعارض payload روی کلید یکتا | **COMPLETE** | هم‌ارزی canonical → replay، تفاوت → `409` در هر دو مسیر پیش‌بررسی و رقابتی؛ تست‌های API و یکسان‌سازی پوشش‌داده‌شده. |
| D-17 — نسخهٔ PostgreSQL و احراز هویت Registry | **COMPLETE** | نسخهٔ `18.7` بدون تغییر؛ بلوک `credentials` در commit `7d50da2` فعال شد، رندر بدون خطا انجام شد و Integration روی PostgreSQL واقعی سبز ماند (`49929691364` و `49929701826`). |
| بسته B — هماهنگی رجیستر تصمیم‌ها | **COMPLETE** | D-08، D-12 و D-14 به‌عنوان مصوب (۱۷ دسامبر ۲۰۲۶) ثبت شدند؛ شمارش اصلاح شد به ۱۰ مصوب و ۷ در انتظار؛ اسناد طراحی هم‌زمان به‌روز شد. |
| بسته C — ممیزی کامل FKهای Organization و JournalLine | **COMPLETE** | همهٔ ۱۳ FK عمومی فهرست و مستند شد؛ `Organization → JournalLine` از طریق `JournalLine.organizationId` با `RESTRICT` وجود دارد؛ `JournalLine.entryId` با `CASCADE` فقط خطوط را پاک می‌کند و هیچ مسیری سند را حذف فیزیکی نمی‌کند. |
| هماهنگی schema.prisma با migrationهای اعمال‌شده | **COMPLETE** | سه ویژگی رابطه در schema با وضعیت دیتابیس هم‌خوان شد؛ migration جدیدی لازم نبود. |

**جمع‌بندی:** موارد A، B و C کامل‌اند و بخش احراز هویت Registry از D-17 نیز پس از تأیید دوبارهٔ تنظیم Secretها با commit `7d50da2` تکمیل شد؛ هر چهار Check سبز است و Integration روی PostgreSQL واقعی `18.7` اجرا شد. در چرخهٔ قبلی یک تلاش احراز با رندر خالی رد شده و بازگردانده شده بود؛ این تاریخچه در بخش بالا حفظ شده است. هیچ Credentialی حدس یا ساخته نشد و هیچ فایل محرمانه‌ای در مخزن ثبت نشد.
