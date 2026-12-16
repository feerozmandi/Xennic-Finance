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

## ۳. مدل داده

جدول‌های جدید در `public`:

- `Account` — کد حساب، نام، نوع (دارایی/بدهی/سرمایه/درآمد/هزینه)، `normalBalance`، فعال‌بودن، سلسله‌مراتب اختیاری.
- `JournalEntry` — `status` با enum `DRAFT/POSTED/VOID`، `entryDate`، `idempotencyKey`، `version`، `deletedAt`، `reversalOfEntryId` (برای آینده).
- `JournalLine` — `side` (DEBIT/CREDIT)، `amountMinor` با `NUMERIC(24,0)` و `CHECK (amount_minor > 0)`، `organizationId` تکراری برای پرس‌وجو و تریگر هم‌ارزی.
- `AccountingPeriod` — `fiscalYear`، `number`، `startDate`، `endDate`، وضعیت OPEN/CLOSED.
- `JournalEntryEvent` — `eventType`، `actorUserId`، `beforeState`/`afterState`، `reason`، `correlationId`.

Constraintها و ایندکس‌ها شامل یکتا بودن `(organization_id, idempotency_key)`، یکتا بودن `(organization_id, code)` برای حساب‌ها، یکتا بودن `(organization_id, fiscal_year, number)` برای دوره‌ها، و ایندکس‌های پرس‌وجویی است.

## ۴. تریگرهای پایگاه داده

- `enforce_journal_line_organization`: پیش از INSERT/UPDATE هر خط، بررسی می‌کند `organization_id` خط با سازمانِ سند و حساب یکی باشد (در Prisma قابل بیان نیست).
- `forbid_posted_entry_mutation`: UPDATE یا DELETE روی سند با `status = POSTED` را رد می‌کند.
- `forbid_line_change_on_posted_entry`: UPDATE و DELETE خطِ سند پست‌شده را رد می‌کند (تغییر مبلغ، سمت، دیدگاه یا جابه‌جایی خط به سند دیگر).
- `check_journal_line_balance`: تریگر DEFERRABLE بررسی می‌کند که مجموع بدهکار و بستانکار هر سند در لحظهٔ Commit برابر باشد.

## ۵. Domain و سرویس

- `src/accounting/money.ts`: پارسر سخت‌گیرانهٔ مبلغ (حداکثر یک رقم اعشاری، رد جداکننده‌های هزارگانی، رد نماد علمی، رد صفر و منفی، سقف `MAX_MINOR_UNITS`) و قالب‌بندی رشته‌ای.
- `src/accounting/calendar.ts`: تشخیص سال کبیسه، طول اسفند، مرزهای سال و عملیات افزودن ماه.
- `src/accounting/journal.ts`: اعتبارسنجی خط (مبلغ bigint و مثبت، سمت معتبر، سقف) و اعتبارسنجی سند (حداقل یک خط، تعادل بدهکار/بستانکار).
- `JournalService`: ایجاد با بازگشت همان رکورد در تکرار کلید یکتا، ویرایش با `version` و بررسی ۴۰۹ در تداخل، حذف منطقی، بازیابی، فهرست‌کردن با صفحه‌بندی.
- رویدادها (`CREATED`، `UPDATED`، `SOFT_DELETED`، `RESTORED`) در همان تراکنش سند ثبت می‌شوند.

## ۶. API

- `POST /journal` — ایجاد پیش‌نویس (کلید یکتا الزامی).
- `GET /journal` — فهرست با `page`/`pageSize`.
- `GET /journal/:id` — مشاهده.
- `PATCH /journal/:id` — ویرایش با `version` و خطوط جدید.
- `DELETE /journal/:id` — حذف منطقی با `version`.
- `POST /journal/:id/restore` — بازیابی با `version`.

مسیرهای نوشتن فقط برای `ACCOUNTANT`، `ADMIN` و `OWNER` و مسیرهای خواندن برای `VIEWER` و سه نقش دیگر باز است؛ کنترل در `RolesGuard` و سمت سرور اعمال می‌شود. هیچ endpoint برای `POSTED`، بستن دوره یا قطعی‌سازی وجود ندارد.

## ۷. تست‌ها

- `src/accounting/money.spec.ts` — پارسر، رندر و سقف مبلغ.
- `src/accounting/calendar.spec.ts` — سال کبیسه، طول اسفند، مرزهای سال، پیوستن سال‌های پشت‌سرهم، round-trip تاریخ و تثبیت مرزهای Esfand به نیمه‌شب UTC.
- `src/accounting/journal.spec.ts` — اعتبارسنجی خط و تعادل سند.
- `src/modules/journal/journal.service.spec.ts` — ایجاد، replay کلید یکتا، رد سند ناقص، تداخل نسخه، نبود سند در سازمان دیگر.
-
- `test/journal-api.e2e.ts` — آزمون‌های API روی پایگاه واقعی: ساخت با `YYYY-MM-DD`، replay کلید یکتا بدون سند تکراری، جداسازی سازمان‌ها (۴۰۴ برای سند سازمان دیگر)، ۴۰۹ برای نسخه ناسازگار، ۴۰۰ برای پیام نامتعادل، ۴۰۳ برای VIEWER و ۴۰۱ بدون هدر CSRF. دو آزمون هم‌زمان (Concurrency) نیز دارد: دو PATCH موازی با یک `version` باید دقیقاً یکی ۲۰۰ و یکی ۴۰۹ بدهند، و دو POST موازی با یک کلید یکتا باید یک سند و یک نشانهٔ replay تولید کنند.
- `test/journal.e2e.ts` — آزمون‌های Constraint روی PostgreSQL واقعی: پذیرش جفت خط متعادل، رد سند ناقتصادی در لحظهٔ Commit، رد خطِ بین‌سازمانی (در برابر سند و در برابر حساب)، رد مرجع ناموجود، رد UPDATE و DELETE روی خطوط سند پست‌شده، رد UPDATE و DELETE روی خود سند پست‌شده، و حذف منطقی بدون پاک‌شدن ردیف. این فایل در CI (Job integration با PostgreSQL) اجرا می‌شود و در محیط محلی بدون پایگاه‌داده واقعی رد می‌شود.

### نتیجهٔ اجراها در محیط محلی

| کنترل | نتیجه |
| --- | --- |
| تست‌های واحد (`vitest`) | ۱۴ فایل، ۸۴ تست — **همهٔ ۸۴ پاس** (شامل ۲۳ تست جدید حسابداری و سرویس) |
| Lint (`eslint`) | **پاس**، بدون هشدار |
| Typecheck (`tsc --noEmit`) | اجرا نشد — موتور Prisma در دسترس نیست و کلاینت تولیدشدهٔ مخزن پیش از افزودن enumهای جدید ساخته شده است |
| Build (`nest build`) | اجرا نشد، به همان دلیل Typecheck |
| Migration روی PostgreSQL واقعی | در این محیط اجرا نشد (هیچ نمونهٔ PostgreSQL محلی در دسترس نیست)؛ اجرای پاک‌سازی‌شده (clean) در Job integration با PostgreSQL 18.7 و آزمون‌های `test/journal.e2e.ts` ارائه شده است |

## ۸. محدودیت‌های محیطی (دقیق و قابل استناد)

- موتور Prisma در این محیط آفلاین قابل دانلود نیست (`binaries.prisma.sh` در دسترس نیست)؛ `prisma generate` با خطای شبکه شکست خورد. کلاینت تولیدشدهٔ موجود در مخزن، پیش از افزودن enumهای جدید (`JournalEntryStatus`، `JournalLineSide`، `AccountType`، `PeriodStatus`) ساخته شده است.
- اجرای `tsc --noEmit` اکنون ممکن است، اما تنها خطاهایی را گزارش می‌کند که به کلاینت تولیدشدهٔ قدیمی اشاره دارند (`Property 'journalEntry' does not exist on type 'PrismaService'` و هم‌اکنشی‌ها)؛ این خطاها با `prisma generate` در CI از بین می‌روند و با ویرایش دستی کلاینت حل نمی‌شوند.
- در این محیط، `prisma generate --no-engine` نیز به دانلود `schema-engine.gz.sha256` نیاز دارد و با خطای شبکه شکست می‌خورد. در CI، مرحلهٔ `Generate Prisma Client` پیش از Typecheck، Build و تست‌ها اجرا می‌شود و پس از تولید کلاینت، کد با مدل‌های تازه‌افزوده سازگار خواهد بود. این محدودیت محیطی است، نه شکست کنترل کیفیت؛ ادعای پاس شدن Typecheck یا Build در این گزارش ثبت نمی‌شود.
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

Job `API — typecheck, build, lint, unit tests` در اجرای آخر سبز شد: `prisma generate` با چهار فیلد برعکس تازه‌افزوده، سپس `tsc`، `nest build`، `eslint` و `vitest` (۸۴ تست) بدون خطا پایان یافت. `Web` و `Secret scan` نیز سبزند. Job یکپارچه‌سازی PostgreSQL در هر اجرای اخیر در مرحلهٔ `Docker pull` با `exit code 1` متوقف شد؛ چون ایمیج `postgres:18.7` از این محیط در دسترس نیست، تست‌های یکپارچه‌سازی در CI اجرا نشدند. بنابراین وضعیت کلی رضایت‌بخش نیست و ادامهٔ کار به رفع این مانع زیرساختی وابسته است.

### ۹.۴.۴ بازبینی حذف سازمان و نگهداری سوابق (بسته D)

- **رابطه‌های خارجی:** در migration مبنا، `Organization → JournalEntry`، `Organization → JournalLine` و `Organization → JournalEntryEvent` همه `ON DELETE CASCADE` هستند. `JournalLine.accountId` نیز `RESTRICT` است و `JournalLine.entryId` به سند مادر `CASCADE` دارد. در سطح Prisma هیچ متدی برای حذف سند وجود ندارد؛ حذف در برنامه فقط منطقی (`deletedAt`) است.
- **مسیرهای حذف:** از API هیچ مسیری وجود ندارد. حذف فیزیکی فقط از طریق کوئری مستقیم روی `Organization` (یا یک endpoint آیندهٔ مدیریت سازمان‌ها) ممکن است. در تست‌ها، `cleanupOrganization` عمداً سازمان را حذف می‌کند و به همین دلیل cascade را تحریک می‌کند.
- **اثبات خطر:** با PGlite، حذف یک سازمان دارای یک پیش‌نویس و دو خط، `DELETE` را با موفقیت انجام داد و `JournalEntry` و `JournalLine` را برداشت (`entries left = 0`). همان آزمایش با `ON DELETE RESTRICT` در یک دیتابیس آزمایشی جدا، `DELETE` را با SQLSTATE `23001` رد می‌کند. بنابراین سیاست فعلی با هدف D-12 («حذف خودکار سوابق مالی ممنوع») ناسازگار است، هرچند در مسیر عادی کاربر قابل دسترسی نیست.
- **گزینه‌های اصلاحی (فقط پیشنهاد، بدون اعمال):**
  1. تبدیل رابطه‌های `Organization → JournalEntry` و `Organization → JournalLine` به `RESTRICT`/`NO ACTION`؛
  2. افزودن ستون `deletedAt` به `Organization` و تبدیل حذف به غیرفعال‌سازی منطقی؛
  3. ممنوعیت حذف سند توسط `JournalEntryEvent` با `RESTRICT` روی `JournalEntryEvent.entryId`؛
  4. مسیر مدیریتی کنترل‌شدهٔ حذف سازمان فقط پس از اثبات «بدون سابقهٔ مالی».
- **پیشنهاد Migration افزایشی (نه اجرا):** یک migration جدید که ابتدا constraintهای CASCADE را حذف و با `NOT VALID` بازنویسی، سپس در پایان `VALIDATE CONSTRAINT` انجام دهد؛ همراه با ستون `Organization.deletedAt` و یک دیدگاه `Organization_deleted_org_idx`. این migration عمداً **نشت**‌افتاده نیست و تا تصویب مالک اجرا نمی‌شود.
- **سؤال به مالک:** «آیا حذف فیزیکی یک Organization باید با حذف تاریخچهٔ مالی‌اش همراه باشد یا نه؟ اگر نه، آیا رابطه‌ها باید `RESTRICT` شوند و حذف سازمان به «غیرفعال‌سازی منطقی» تغییر کند؟»

### ۹.۴.۵ کنترل مجدد تصمیم‌های مصوب (بسته E)

- **D-01:** فقط `DRAFT`؛ `POSTED`/`VOID` در enum وجود دارند اما هیچ مسیر کدی آن‌ها را تنظیم نمی‌کند. `POST /journal` فقط سند ایجاد می‌کند، `PATCH` فقط روی `DRAFT` مجاز است و `DELETE`/`restore` فقط حذف/بازگردانی منطقی‌اند. هیچ endpoint یا متد FINALIZE/CLOSE وجود ندارد.
- **D-02:** `amountMinor` با `NUMERIC(24,0)` و پارسر سخت‌گیرانهٔ `bigint`؛ مپر رشته‌ای در `prisma-money.ts`؛ هیچ محاسبهٔ شناور نداریم.
- **D-07:** همهٔ جداول جدید در `public` هستند.
- **D-08:** تقویم شمسی در `calendar.ts`؛ تست‌ها سال کبیسه، طول اسفند و مرزهای سال را پوشش می‌دهند.
- **D-10:** `(organization_id, idempotency_key)` یکتا است و کلید پیش از محاسبهٔ canonical استفاده می‌شود. رفتار تکرار با payload متفاوت عبارت است از بازگردانی سند اصلی با `replayed: true` و بدون ایجاد رکورد تکراری (در تست تأیید شد).
- **D-12:** `JournalEntryEvent` در همان تراکنش سند می‌نویسد؛ نیاز به `replayed`/`eventType` در پاسخ وجود دارد. حذف منطقی با `deletedAt` و `restore` انجام می‌شود.
- **D-14:** نقش‌ها در `Role` و مجوزها در کنترلر/گارد اعمال می‌شوند؛ `VIEWER` برای نوشتن ۴۰۳ می‌گیرد.

### ۹.۵ بازبینی AuditLog و نگهداری (بسته F)

- **شکست عمومی AuditLog پس از commit:** `AuditService.record` عمداً «best-effort» است؛ اگر درج ردیف `AuditLog` شکست بخورد، `AuditService` آن را می‌بلعد (catch) و فقط لاگ می‌نویسد؛ بنابراین تغییر دفتر روزنامه که قبلاً commit شده رول‌بک نمی‌شود و درخواست همچنان موفق (مثلاً ۲۰۱) بازمی‌گردد — تنها چیزی که از دست می‌رود، همان ردیف AuditLog است. این رفتار با D-12 سازگار است: D-12 اتمیک بودن را برای `JournalEntryEvent` (همان تراکنش تغییر) تعریف می‌کند و `AuditLog` جدول عمومی و جداگانه است. پیامد عملی: ممکن است دفتر روزنامه‌ای تغییر کند ولی ردیف AuditLog مربوطه نباشد؛ این شکاف با لاگ ساختاریافته (`event: audit.write.failed`) و با correlation id قابل تشخیص است، اما تضمین سازگاری دقیق دو جدول نیست. اگر مالک بخواهد AuditLog هم اتمیک باشد، باید `AuditService` در همان تراکنش نوشته شود (تغییر قرارداد و در زمان نوشتن، جلوتر از D-12 فاز ۲.۱).
- **تغییرناپذیری JournalEntryEvent:** در سطح API هیچ route، controller یا متد سرویسی برای ویرایش یا حذف رویداد وجود ندارد؛ فقط `create` درون تراکنش‌های `create`/`update`/`softDelete`/`restore` فراخوانی می‌شود. هیچ مسیر HTTP یا متد سرویسی برای دسترسی مستقیم به رویداد وجود ندارد.
- **حذف فیزیکی تاریخچه:** مسیرهای عادی (`DELETE /journal/:id`) فقط `deletedAt` را ست می‌کنند؛ `JournalLine`ها حذف نمی‌شوند و هیچ کدی `deleteMany`/`delete` روی `JournalEntryEvent` یا `JournalLine` در سرویس‌ها وجود ندارد. نگهداری نیز هاردکد نشده است (هیچ بازهٔ انقضا یا purge در کد نیست).
- **داده‌های حساس در `beforeState`/`afterState`:** فقط `version`، `lineCount` و در صورت لزوم `deletedAt` نوشته می‌شود؛ مبلغ خطوط، توضیح سند یا مشخصات حساب‌ها در JSON رویداد ذخیره نمی‌شوند، بنابراین افشای اطلاعات مالی در رویدادهای تغییر محدود است.
- **`ON DELETE CASCADE` از سازمان:** `Organization → JournalEntry → JournalEntryEvent` و `Organization → JournalLine` همه `ON DELETE CASCADE` هستند. در سطح منطق برنامه مسیر حذف سازمان وجود ندارد، اما اگر روزی یک اپراتور (یا یک future endpoint) سازمان را حذف کند، کل تاریخچهٔ مالی آن سازمان با آن حذف می‌شود. این یک ریسک واقعی برای نگهداری سابقهٔ حسابداری است و به‌عنوان **بلوکر** گزارش می‌شود؛ طبق دستور کار هیچ تغییری در این migration انجام نشد و هیچ migration جدیدی برای تغییر آن صادر نشد — تصمیم نهایی (soft-delete سازمان، محدودسازی حذف فیزیکی، یا حفظ CASCADE برای purge مشخص) نیازمند تأیید مالک است.
