# فاز ۲ — بستهٔ ۰: پیشنهاد داده‌مدل و مهاجرت

این سند طرح پایگاه‌داده را برای بسته‌های ۲.۱ تا ۲.۳ تعریف می‌کند. هیچ
فایل مهاجرت‌ای هنوز نوشته نشده است؛ نام‌گذاری و شماره‌گذاری زیر پیشنهادی است.

## ۱. اصول مهاجرت

- هر تغییر اسکیما **یک فایل مهاجرت مستقل** با timestamp جدید می‌گیرد؛
  شماره‌ها در فاز ۲ از `20261216000000` شروع می‌شوند و بعد از تاریخ
  اجرا نام‌گذاری می‌شوند.
- هر مهاجرت باید روی **پایگاه خالی** از صفر اجرا شود و نتیجه‌اش با اسکیمای
  موردنظر هم‌ارز باشد.
- تا پایان فاز ۲ هیچ دستور `DROP` یا `ALTER COLUMN ... TYPE` نباید
  صادر شود؛ تغییر مکرر نام/نوع با الگوی «افزودن، دوپله‌کردن، حذف در فاز
  بعد» انجام می‌شود.
- مهاجرت‌ها در یک تراکنش `BEGIN … COMMIT` نوشته می‌شوند تا وضعیت نیمه‌کاره
  باقی نماند.
- قبل از هر اجرای روی محیط غیرحوتر، از `scripts/db/backup.sh` استفاده
  می‌شود؛ خروجی بکاپ هرگز داخل مخزن نمی‌ماند.
- مهاجرت‌های فاز ۲ **هیچ‌گاه** روی پایگاه دادهٔ سازمان یا روی هاست
  اجرا نمی‌شوند.

## ۲. جدول‌های پیشنهادی

### ۲.۱ `Account`

| ستون | نوع | قید |
| --- | --- | --- |
| `id` | `UUID` | PK، پیش‌فرض `gen_random_uuid()` |
| `organization_id` | `UUID` | NOT NULL، FK → `Organization(id)` |
| `code` | `TEXT` | NOT NULL، یکتا در `(organization_id, code)` |
| `name` | `TEXT` | NOT NULL |
| `type` | enum `AccountType` | NOT NULL: `ASSET`، `LIABILITY`، `EQUITY`، `REVENUE`، `EXPENSE` |
| `normal_balance` | enum `NormalBalance` | NOT NULL: `DEBIT` یا `CREDIT` |
| `is_contra` | `BOOLEAN` | NOT NULL، پیش‌فرض `false` |
| `parent_id` | `UUID` | NULL، FK → `Account(id)`، `ON DELETE RESTRICT` |
| `is_active` | `BOOLEAN` | NOT NULL، پیش‌فرض `true` |
| `is_system` | `BOOLEAN` | NOT NULL، پیش‌فرض `false` |
| `created_at`، `updated_at` | `TIMESTAMPTZ` | NOT NULL، پیش‌فرض `now()` |

محدودیت‌های اضافه:

- `UNIQUE (organization_id, id)` برای شاخص یکتاِ ترکیبی.
- `CHECK (parent_id IS NULL OR parent_id <> id)`.
- `CHECK` هم‌گونی `normal_balance` با `type` و `is_contra` (بخش ۴ سند
  چارچوب حساب‌ها).
- `CHECK (is_system = false OR is_active = true)` تا حساب سیستمی غیرفعال
  نشود.
- شاخص `(organization_id, parent_id, code)` برای فهرست درخت و
  `(organization_id, is_active)` برای انتخاب‌گر.

### ۲.۲ `JournalEntry`

| ستون | نوع | قید |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `organization_id` | `UUID` | NOT NULL، FK → `Organization(id)` |
| `entry_type` | `TEXT` | NOT NULL، `CHECK (entry_type IN ('MANUAL','ADJUSTMENT'))` |
| `status` | enum `JournalEntryStatus` | NOT NULL: `DRAFT`، `POSTED`، `VOID` |
| `entry_date` | `DATE` | NOT NULL |
| `description` | `TEXT` | NULL |
| `external_reference` | `TEXT` | NULL |
| `idempotency_key` | `UUID` | NULL، یکتا در `(organization_id, idempotency_key)` |
| `version` | `INTEGER` | NOT NULL، پیش‌فرض `1` |
| `created_by_user_id` | `UUID` | NULL، FK → `User(id)` |
| `posted_at` | `TIMESTAMPTZ` | NULL |
| `posted_by_user_id` | `UUID` | NULL، FK → `User(id)` |
| `reversal_of_entry_id` | `UUID` | NULL، FK → `JournalEntry(id)` |
| `created_at`، `updated_at` | `TIMESTAMPTZ` | NOT NULL |

محدودیت‌ها:

- `UNIQUE (organization_id, id)`.
- `CHECK (status <> 'POSTED' OR (posted_at IS NOT NULL AND posted_by_user_id IS NOT NULL))`.
- `CHECK (reversal_of_entry_id IS NULL OR status = 'POSTED')`.
- `CHECK (status <> 'VOID' OR (posted_at IS NULL AND posted_by_user_id IS NULL))`.
- شاخص `(organization_id, entry_date, status)` و `(organization_id, created_at)`.

### ۲.۳ `JournalLine`

| ستون | نوع | قید |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `journal_entry_id` | `UUID` | NOT NULL، FK → `JournalEntry(id)`، `ON DELETE CASCADE` |
| `organization_id` | `UUID` | NOT NULL، FK → `Organization(id)` (برای محدودسازی و گزارش) |
| `line_number` | `INTEGER` | NOT NULL، `CHECK (line_number > 0)` |
| `account_id` | `UUID` | NOT NULL، FK → `Account(id)` |
| `side` | enum `JournalLineSide` | NOT NULL: `DEBIT` یا `CREDIT` |
| `amount_minor` | `NUMERIC(24,0)` | NOT NULL، `CHECK (amount_minor > 0)`؛ واحد: یک‌دهم تومان (برابر یک ریال)؛ عدد صحیح در لایهٔ دامنه (`bigint`) و در پایگاه (`NUMERIC` بدون بخش اعشاری) |
| `memo` | `TEXT` | NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL |

محدودیت‌ها:

- `UNIQUE (journal_entry_id, line_number)`.
- شاخص `(account_id)` برای دفتر حساب و `(organization_id, account_id)`.
- `organization_id` در خط از `JournalEntry` تکرار می‌شود تا پرس‌وجوهای
  گزارشی بدون join به ورودی و همچنین محدودسازی سازمانی سریع‌تر شود.

### ۲.۴ `AccountingPeriod`

| ستون | نوع | قید |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `organization_id` | `UUID` | NOT NULL، FK → `Organization(id)` |
| `fiscal_year` | `INTEGER` | NOT NULL، `CHECK (fiscal_year > 0)` |
| `number` | `SMALLINT` | NOT NULL، `CHECK (number BETWEEN 1 AND 12)` |
| `start_date` | `DATE` | NOT NULL |
| `end_date` | `DATE` | NOT NULL |
| `label` | `TEXT` | NOT NULL (مثلاً `۱۴۰۵/۰۱`) |
| `status` | enum `PeriodStatus` | NOT NULL: `OPEN` یا `CLOSED` |
| `closed_at` | `TIMESTAMPTZ` | NULL |
| `closed_by_user_id` | `UUID` | NULL، FK → `User(id)` |
| `reopen_reason` | `TEXT` | NULL |

محدودیت‌ها: `UNIQUE (organization_id, fiscal_year, number)`،
`CHECK (end_date > start_date)`، `CHECK` هماهنگی `status` و `closed_at`،
`CHECK (reopen_reason IS NULL OR status = 'OPEN')`. شاخص
`(organization_id, start_date, end_date)`.

### ۲.۵ `JournalEntryEvent`

تاریخچهٔ وضعیت، جدا از `AuditLog` (که برای رویدادهای امنیتی است):

| ستون | نوع |
| --- | --- |
| `id` | UUID PK |
| `journal_entry_id` | UUID NOT NULL، FK → `JournalEntry(id)` |
| `from_status` | enum `JournalEntryStatus` NULL |
| `to_status` | enum `JournalEntryStatus` NOT NULL |
| `actor_user_id` | UUID NULL، FK → `User(id)` |
| `reason` | TEXT NULL |
| `correlation_id` | TEXT NULL |
| `occurred_at` | TIMESTAMPTZ NOT NULL DEFAULT now() |

شاخص `(journal_entry_id, occurred_at)`. این جدول می‌تواند در فاز ۲.۱
ساخته شود و در ۲.۳ استفاده گردد.

### ۲.۶ جدول شماره‌گذاری (برای پست‌شدن، نه برای ۲.۱)

`journal_entry_sequence(organization_id, fiscal_year, last_number)` با
`UNIQUE (organization_id, fiscal_year)` و گرفتن قفل `SELECT ... FOR UPDATE`
در تراکنش پست‌شدن. در فاز ۲ فقط طراحی می‌شود؛ چون پست‌شدن اجرا نمی‌شود.

## ۳. محدودیت Prisma و ارجاع‌های ترکیبی

Prisma ۷ رابطه‌ها را با یک ستون FK تعریف می‌کند؛ FK چندستونی در
`schema.prisma` قابل بیان نیست. بنابراین اگر بخواهیم خط ورودی هم‌زمان به
ورودی و حساب همان سازمان اشاره کند، دو راه داریم:

- **توصیه:** `organization_id` را در `JournalLine` نگه داریم، FK
  تک‌ستونی به `JournalEntry` و `Account` اعمال شود، و یک تریگر
  `BEFORE INSERT OR UPDATE` بررسی کند که `organization_id` خط با
  `organization_id` ورودی و حساب یکی باشد. این تریگر همان تضمین را می‌دهد
  و در Prisma قابل نگهداری است.
- راه جایگزین: FK ترکیبی را فقط در SQL اضافه کنیم و در اسکیمای Prisma
  بیان نکنیم؛ اما این کار «شکاف» بین مدل و پایگاه‌داده می‌سازد و
  `prisma migrate` آینده می‌تواند آن را ببیند/دست‌کاری کند. پس توصیه
  نمی‌شود.

همین محدودیت برای `UNIQUE (organization_id, id)` اعمال نمی‌شود؛ آن یک
unique index عادی است و در Prisma با `@@unique` قابل بیان است.

## ۴. تریگرها (طرح)

تریگرها باید در همان مهاجرت ساخته شوند و در آزمون‌های یکپارچه تأیید
شوند. نمونه‌های کوتاه:

**تعادل ورودی (تأخیری):**

```sql
CREATE OR REPLACE FUNCTION assert_entry_balanced() RETURNS trigger AS $$
DECLARE
  v_entry uuid;
  v_debit numeric;
  v_credit numeric;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id THEN
    FOR v_entry IN SELECT * FROM (VALUES (OLD.journal_entry_id), (NEW.journal_entry_id)) AS t(e) LOOP
      SELECT COALESCE(SUM(amount_minor) FILTER (WHERE side = 'DEBIT'), 0),
             COALESCE(SUM(amount_minor) FILTER (WHERE side = 'CREDIT'), 0)
        INTO v_debit, v_credit
        FROM journal_line WHERE journal_entry_id = v_entry.e;
      IF v_debit <> v_credit THEN
        RAISE EXCEPTION 'ورودی نامتعادل است', SQLSTATE '23514';
      END IF;
    END LOOP;
  ELSE
    SELECT COALESCE(SUM(amount_minor) FILTER (WHERE side = 'DEBIT'), 0),
           COALESCE(SUM(amount_minor) FILTER (WHERE side = 'CREDIT'), 0)
      INTO v_debit, v_credit
      FROM journal_line WHERE journal_entry_id = COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
    IF v_debit <> v_credit THEN
      RAISE EXCEPTION 'ورودی نامتعادل است', SQLSTATE '23514';
    END IF;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER journal_line_balance
AFTER INSERT OR UPDATE OR DELETE ON journal_line
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION assert_entry_balanced();
```

**نامتغیری ورودی پست‌شده:**

```sql
CREATE OR REPLACE FUNCTION forbid_posted_mutation() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'POSTED' THEN
    RAISE EXCEPTION 'ورودی پست‌شده قابل تغییر نیست', SQLSTATE '23514';
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entry_immutable
BEFORE UPDATE OR DELETE ON journal_entry
FOR EACH ROW EXECUTE FUNCTION forbid_posted_mutation();
```

**خطوط ورودی پست‌شده:** افزودن خط به ورودیِ پست‌شده، ویرایش مبلغ یا
حساب یا جهت خط موجود، و حذف هر خط از ورودیِ پست‌شده ممنوع است؛ این
محدودیت با همان الگوی `BEFORE UPDATE OR DELETE` و یک زیرپرسی روی وضعیت
ورودی اجرا می‌شود. جابه‌جایی خط بین دو ورودی
(`NEW.journal_entry_id <> OLD.journal_entry_id`) همیشه ممنوع است، چون
حتی در پیش‌نویس هم معنایی ندارد. بدنهٔ کامل تریگر خط در این سند منتشر
نشده است، اما قاعدهٔ نامتغیری در این بخش و در `07-technical-review.md`
§۴.۳ دکار گردیده است.

**قفل دوره:** یک `BEFORE UPDATE` روی `journal_entry` که وقتی
`NEW.status = 'POSTED'` شد، وجود دورهٔ `CLOSED` حاوی `NEW.entry_date` را
بررسی و در صورت وجود خطا دهد.

**هم‌ارزی سازمان در خطوط:** `BEFORE INSERT OR UPDATE` روی `journal_line` که
`organization_id` خط را با سازمان ورودی و سازمان حساب مقایسه می‌کند.

**قاعدهٔ بازگشت:** `BEFORE INSERT` روی `journal_entry` که هدف
`reversal_of_entry_id` باید `POSTED` باشد، خودش بازگشت‌یافته نباشد و همان `organization_id` سازمان را داشته باشد.

**ثابت‌بودن کد حساب:** `BEFORE UPDATE OF code` روی `account` که اگر خطی به
حساب اشاره کند، تغییر کد را رد می‌کند.

**سازگی درخت:** `BEFORE INSERT OR UPDATE` روی `account` که کد فرزند را با
کد والد مقایسه می‌کند، چرخه را با یک پرس‌وجوی بازگشتی رد می‌کند و
مطمئن می‌شود والد در همان `organization_id` قرار دارد.

## ۵. ویوهای گزارشی

- `v_unbalanced_entries`: ورودی‌هایی که مجموع بدهی و بستاندشان یکسان نیست؛
  باید در هر بازه خالی باشد.
- `v_trial_balance`: تفکیک حساب بر اساس دوره، با ستون‌های مجموع بدهی،
  بستاند و تراز.
- `v_account_ledger`: حرکت‌های یک حساب با ارجاع به ورودی و شمارهٔ خط.

ویوها برای پرس‌وجو و آزمون هستند، نه جایگزین قواعد؛ هیچ ورودی نامتعادل
نمی‌تواند از تریگر رد شود، حتی اگر در گزارش دیده نشود.

## ۶. تست‌های پایگاه‌دادهٔ پیشنهادی

1. اجرای همهٔ مهاجرت‌ها روی پایگاه خالی → تعداد جدول‌ها/استفاده‌ها با
   اسکیما هم‌ارز باشد.
2. اجرای مهاجرت روی پایگاهی که قبلاً اجرا شده → با `migrate deploy` باید
   گزارش دهد که مهاجرت قبلاً ثبت شده و دوباره اجرا نشود؛ تکرار دستی یک
   فایل SQL معادل «اجرای دوباره» نیست و باید آزمون جداگانه داشته باشد.
3. افزودن خط نامتعادل در یک تراکنش → تراکنش رول‌بک و پیام خطا.
   چون تریگر تأخیری است، خطا در لحظهٔ تأیید تراکنش (COMMIT) روی می‌آید؛
   آزمون باید همین لحظه را مدنظر داشته باشد.
4. تغییر مبلغ خط ورودی پست‌شده → خطا و تغییر اعمال‌نشده.
5. حذف ورودی پیش‌نویس → موفق؛ حذف ورودی پست‌شده → خطا.
6. افزودن خط به دورهٔ بسته (پس از شبیه‌سازی پست‌شدن) → خطا.
7. خط با مبلغ صفر یا منفی → خطا.
8. دو خط با یک شمارهٔ خط در یک ورودی → خطا.
9. تغییر کد حساب دارای خطوط → خطا.
10. ایجاد چرخه در درخت حساب‌ها → خطا.

## ۷. نکات نگهداری

- ستون‌های `NUMERIC(24,0)` باید در هر مهاجرت با همان دقت ساخته شوند؛
  تغییر دقت یعنی مهاجرت داده و باید جداگانه بررسی شود. ستون نباید
  مقیاس اعشاری داشته باشد؛ بخش اعشاری فقط در لایهٔ نمایش/API ساخته می‌شود.
- enumهای Postgres برای `status` و `side` مناسب‌اند؛ افزودن مقدار جدید
  (مثلاً وضعیت جدید) یک مهاجرت کوچک است و باید در ADR جدید ثبت شود.
- `TIMESTAMPTZ` برای زمان ثبت، `DATE` برای تاریخ دفتر؛ این دو هرگز قابل
  جایگزینی یکدیگر نیستند.
- ستون‌های `created_at`/`updated_at` برای همهٔ جدول‌های مالی حفظ می‌شوند؛
  گزارش‌های «چه زمانی ثبت شد» از آن‌ها می‌آیند، نه از `entry_date`.
