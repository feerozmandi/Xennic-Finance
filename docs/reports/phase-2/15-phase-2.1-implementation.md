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
- `forbid_line_change_on_posted_entry`: DELETE خطِ سند پست‌شده را رد می‌کند.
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
- `src/accounting/calendar.spec.ts` — سال کبیسه، طول اسفند، مرزهای سال و round-trip تاریخ.
- `src/accounting/journal.spec.ts` — اعتبارسنجی خط و تعادل سند.
- `src/modules/journal/journal.service.spec.ts` — ایجاد، replay کلید یکتا، رد سند ناقص، تداخل نسخه، نبود سند در سازمان دیگر.
- `test/journal.e2e.ts` — آزمون‌های Constraint روی PostgreSQL واقعی: رد سند ناقتصادی در لحظهٔ Commit، رد خطِ بین‌سازمانی، تغییرناپذیری سند پست‌شده و حذف منطقی بدون پاک‌شدن ردیف. این فایل در CI (Job integration با PostgreSQL) اجرا می‌شود و در محیط محلی بدون پایگاه‌داده واقعی رد می‌شود.

### نتیجهٔ اجراها در محیط محلی

| کنترل | نتیجه |
| --- | --- |
| تست‌های واحد (`vitest`) | ۱۴ فایل، ۷۵ تست — **همهٔ ۷۵ پاس** (شامل ۱۴ تست جدید حسابداری) |
| Lint (`eslint`) | **پاس**، بدون هشدار |
| Typecheck (`tsc --noEmit`) | اجرا نشد — موتور Prisma در دسترس نیست و کلاینت تولیدشدهٔ مخزن پیش از افزودن enumهای جدید ساخته شده است |
| Build (`nest build`) | اجرا نشد، به همان دلیل Typecheck |
| Migration روی PostgreSQL واقعی | اجرا نشد (پایگاه‌دادهٔ محلی در دسترس نیست)؛ پوشش آن در `test/journal.e2e.ts` و CI ارائه شده است |

## ۷. محدودیت‌های محیطی (دقیق و قابل استناد)

- موتور Prisma در این محیط آفلاین قابل دانلود نیست (`binaries.prisma.sh` در دسترس نیست)؛ `prisma generate` با خطای شبکه شکست خورد. کلاینت تولیدشدهٔ موجود در مخزن، پیش از افزودن enumهای جدید (`JournalEntryStatus`، `JournalLineSide`، `AccountType`، `PeriodStatus`) ساخته شده است.
- در نتیجه اجرای `tsc`/`nest build` روی درخت کاری محلی ممکن نبود. در CI، مرحلهٔ `Generate Prisma Client` پیش از Typecheck، Build و تست‌ها اجرا می‌شود و پس از تولید کلاینت، کد با مدل‌های تازه‌افزوده سازگار خواهد بود. این محدودیت محیطی است، نه شکست کنترل کیفیت؛ ادعای پاس شدن Typecheck یا Build در این گزارش ثبت نمی‌شود.
- تست‌های واحد ماژول‌های محض اجرا و گزارش شدند؛ ادعای پاس شدن تست‌هایی که اجرا نشده‌اند ثبت نشده است.
