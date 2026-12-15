import { Link } from 'react-router-dom'
import { useSession } from '../features/auth/AuthProvider.jsx'
import { AppShell } from '../components/AppShell.jsx'

/**
 * Landing screen for the Phase 1 shell. It reports what is implemented and
 * where Phase 2 begins; it intentionally shows no fabricated financial data.
 */
export function DashboardPage() {
  const { user } = useSession()
  return (
    <AppShell>
      <section className="hero">
        <h1>پایهٔ فنی، آمادهٔ حسابداری</h1>
        <p>
          این نسخه فقط لایهٔ پایدار را ارائه می‌دهد: ورود با نشست سروری، مجوزها،
          مهر زمانی درخواست‌ها، قراردادهای OpenAPI و ساختار ماژول‌های مالی.
        </p>
        <p style={{ marginTop: 12 }}>
          کاربر: <strong>{user?.displayName ?? '—'}</strong> · نقش:{' '}
          <strong>{user?.role ?? '—'}</strong>
        </p>
      </section>

      <div className="cards">
        <article className="card">
          <h2>حسابداری (فاز ۲)</h2>
          <p>
            دفتر کل، دوبعدیِ متقارن، بستن دوره‌ها و ترکیب‌های اصلاحی. پایهٔ
            عددیِ دقیق اینجا آماده است.
          </p>
        </article>
        <article className="card">
          <h2>قراردادها (فاز ۳)</h2>
          <p>ساختار قرارداد، دسته‌بندی‌ها و پیوند با پروژه‌ها و دستورکاری.</p>
        </article>
        <article className="card">
          <h2>پروژه‌ها (فاز ۳)</h2>
          <p>بوم، بودجه و گزارش پیشرفت؛ بدون ادعای محاسبهٔ نهایی درآمد.</p>
        </article>
        <article className="card">
          <h2>مالیات (فاز ۴)</h2>
          <p>
            نرخ‌ها و قواعد نسخه‌دار؛ ارسال به سامانه بیرونی دائماً جدا و
            صریح.
          </p>
        </article>
      </div>

      <div style={{ marginTop: 20 }}>
        <Link className="button button--ghost" to="/users">
          مدیریت کاربران (نقش‌ها و وضعیت)
        </Link>
      </div>
    </AppShell>
  )
}
