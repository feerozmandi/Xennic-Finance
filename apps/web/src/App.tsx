import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireAuth } from './components/RequireAuth.jsx'
import { LoginPage } from './features/auth/LoginPage.jsx'
import { DashboardPage } from './pages/DashboardPage.jsx'

/**
 * Route table. Only the shell and the authentication flow exist in Phase 1;
 * accounting, contract, project and tax screens are Phase 2+ and are
 * deliberately not stubbed with demo data.
 */
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <DashboardPage />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
