import { NavLink } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useSession } from '../features/auth/AuthProvider.jsx'

const NAV_ITEMS = [
  { to: '/', label: 'نمای کلی', end: true },
  { to: '/accounting', label: 'حسابداری' },
  { to: '/contracts', label: 'قراردادها' },
  { to: '/projects', label: 'پروژه‌ها' },
  { to: '/tax', label: 'مالیات' },
]

/**
 * Application chrome: brand, session identity and the module navigation.
 * Accounting, contract, project and tax destinations are labelled as Phase 2
 * boundaries rather than linking to placeholder screens.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useSession()

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__brand">
          <span aria-hidden="true">ز</span>
          <span>زن‌یک · پایهٔ فنی</span>
        </div>
        <div className="app-header__user">
          <span>{user?.displayName ?? ''}</span>
          <button className="button button--ghost" type="button" onClick={() => void signOut()}>
            خروج
          </button>
        </div>
      </header>

      <div className="layout">
        <nav className="sidebar" aria-label="منوی اصلی">
          <p className="sidebar__title">بخش‌ها</p>
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `sidebar__link${isActive ? ' sidebar__link--active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
          <p className="sidebar__note">
            حسابداری، قراردادها، پروژه‌ها و مالیات در فازهای ۲ تا ۴ پیاده‌سازی می‌شوند.
          </p>
        </nav>
        <section className="content">{children}</section>
      </div>
    </div>
  )
}
