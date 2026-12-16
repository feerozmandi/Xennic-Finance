# توسعه — راه‌اندازی محلی

## پیش‌نیازها

- Node.js ۲۲ LTS (در این محیط ۲۲.۲۲.۳) و npm نسخهٔ ۱۰
- Docker (برای اجرای PostgreSQL محلی و تست‌های یکپارچه)

## راه‌اندازی

```bash
cp .env.example .env
# مقادیر .env را برای دیتابیس محلی تنظیم کنید (فایل .env هرگز کامیت نمی‌شود)

docker compose up -d postgres
docker compose exec postgres pg_isready -U "$POSTGRES_USER"

npm install
npm run generate -w @xennic/api
npm run migrate -w @xennic/api     # prisma migrate deploy
npm run dev                        # API روی :3000
npm run dev:web                    # SPA روی :5173، با پروکسی /api به API
```

## دستورهای رایج

| دستور | کاربرد |
| --- | --- |
| `npm run build` | ساخت بک‌اند و فرانت‌اند |
| `npm test` | آزمون‌های واحد هر دو برنامه |
| `npm run lint` | ESLint هر دو برنامه |
| `npm run test:integration` | آزمون‌های e2e؛ فقط وقتی `DATABASE_URL` وجود دارد اجرا می‌شوند |
| `npm run openapi:export -w @xennic/api` | تولید `apps/web/openapi.json` |
| `npm run api:types -w @xennic/web` | تولید `apps/web/src/api/schema.d.ts` از همان سند |
| `npm run scan:secrets` | بررسی سریع رازها در درخت |

## آزمون‌های یکپارچه

```bash
docker compose -f docker-compose.test.yml up -d postgres
export DATABASE_URL="postgresql://xennic_app:<password>@127.0.0.1:5433/xennic_finance_test?schema=public"
npm run migrate -w @xennic/api
npm run test:integration -w @xennic/api
docker compose -f docker-compose.test.yml down -v
```

## قواعد کد

- هر ماژول در `apps/api/src/modules/<name>` یک `*.module.ts` دارد.
- ورود به کلاینت تولیدشده فقط از `src/db/prisma.ts` انجام می‌شود.
- پیام‌های رابط کاربری فارسی و راست‌به‌چپ‌اند؛ اعداد و مبلغ از کمک‌های
  `apps/web/src/lib/format.ts` عبور می‌کنند.
- تغییر اسکیما بدون افزودن مهاجرت و به‌روزرسانی تست قرارداد، ممنوع است.
