import { FormEvent, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useSession } from './AuthProvider.jsx'

type FieldErrors = { email?: string; password?: string }

/** Validates locally first so Persian users get immediate, specific feedback. */
const validate = (email: string, password: string): FieldErrors => {
  const errors: FieldErrors = {}
  if (!email.trim()) errors.email = 'ایمیل الزامی است'
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'قالب ایمیل معتبر نیست'
  if (!password) errors.password = 'پسورد الزامی است'
  return errors
}

export function LoginPage() {
  const { signIn, error } = useSession()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitting, setSubmitting] = useState(false)

  const from = (location.state as { from?: string } | null)?.from ?? '/'

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const errors = validate(email, password)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    try {
      await signIn(email, password)
      navigate(from, { replace: true })
    } catch {
      // message is surfaced through session.error
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="app-shell">
      <div style={{ maxWidth: 420, margin: '12vh auto', padding: 24 }}>
        <h1 style={{ fontSize: 22, marginBottom: 4 }}>ورود به زن‌یک</h1>
        <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
          پایهٔ فنی فاز ۱ — این صفحه فقط جریان احراز هویت سروری را نشان می‌دهد.
        </p>

        {error ? (
          <div className="error-box" role="alert">
            {error}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate>
          <div className="form-field">
            <label htmlFor="email">ایمیل</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              dir="rtl"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                setFieldErrors((current) => ({ ...current, email: undefined }))
              }}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'email-error' : undefined}
            />
            {fieldErrors.email ? <span id="email-error" role="alert">{fieldErrors.email}</span> : null}
          </div>

          <div className="form-field">
            <label htmlFor="password">پسورد</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value)
                setFieldErrors((current) => ({ ...current, password: undefined }))
              }}
              aria-invalid={Boolean(fieldErrors.password)}
            />
            {fieldErrors.password ? <span role="alert">{fieldErrors.password}</span> : null}
          </div>

          <button className="button" type="submit" disabled={submitting}>
            {submitting ? 'در حال ورود…' : 'ورود'}
          </button>
        </form>

        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 18 }}>
          نشست‌ها در پایگاه دادهٔ سرور ذخیره می‌شوند؛ پسورد با Argon2id هش می‌شود و
          هیچ‌گاه به این صفحه بازنمی‌گردد.
        </p>
      </div>
    </main>
  )
}
