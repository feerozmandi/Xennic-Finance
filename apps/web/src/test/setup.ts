import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Each test starts from a clean DOM; the app shell owns no global listeners.
afterEach(() => {
  cleanup()
})
