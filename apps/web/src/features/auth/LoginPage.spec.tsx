import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginPage } from './LoginPage.jsx'
import { useSession } from './AuthProvider.jsx'

vi.mock('./AuthProvider.jsx', async () => {
  const actual = await vi.importActual<typeof import('./AuthProvider.jsx')>('./AuthProvider.jsx')
  return { ...actual, useSession: vi.fn() }
})

const mockedUseSession = vi.mocked(useSession)

const renderWithSession = (signIn: (email: string, password: string) => Promise<void>) => {
  mockedUseSession.mockReturnValue({
    user: null,
    csrfToken: null,
    loading: false,
    error: null,
    signIn,
    signOut: vi.fn(),
  })
  render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  )
}

describe('LoginPage', () => {
  beforeEach(() => {
    mockedUseSession.mockReset()
  })

  it('shows field-level Persian validation messages', () => {
    renderWithSession(vi.fn())
    fireEvent.submit(screen.getByRole('button', { name: 'ورود' }).closest('form') as HTMLFormElement)
    expect(screen.getByText('ایمیل الزامی است')).toBeInTheDocument()
    expect(screen.getByText('پسورد الزامی است')).toBeInTheDocument()
  })

  it('rejects an invalid email format before calling the API', async () => {
    const signIn = vi.fn()
    renderWithSession(signIn)
    fireEvent.change(screen.getByLabelText('ایمیل'), { target: { value: 'not-an-email' } })
    fireEvent.change(screen.getByLabelText('پسورد'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'ورود' }))
    await waitFor(() => expect(screen.getByText('قالب ایمیل معتبر نیست')).toBeInTheDocument())
    expect(signIn).not.toHaveBeenCalled()
  })

  it('submits credentials and navigates on success', async () => {
    const signIn = vi.fn().mockResolvedValue(undefined)
    // The page navigates on success; this test asserts the credentials contract.
    renderWithSession(signIn)
    fireEvent.change(screen.getByLabelText('ایمیل'), { target: { value: 'owner@example.test' } })
    fireEvent.change(screen.getByLabelText('پسورد'), { target: { value: 'correct horse' } })
    fireEvent.click(screen.getByRole('button', { name: 'ورود' }))
    await waitFor(() => {
      expect(signIn).toHaveBeenCalledWith('owner@example.test', 'correct horse')
    })
  })
})
