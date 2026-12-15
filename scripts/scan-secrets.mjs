// Dependency-free guard for accidental credential commits. Complements (and
// stays useful locally when) the gitleaks job in CI.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', '.next', 'build', 'out'])
const SKIP_FILES = new Set(['package-lock.json', 'openapi.json'])
// Test fixtures intentionally contain placeholder passwords; they are not
// credentials and must never be reused outside a test database.
const SKIP_PATHS = ['/test/', '.spec.', '.e2e.']
const PATTERNS = [
  ['private key block', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{20,}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['generic API key assignment', /\b(?:api[_-]?key|secret)\s*[:=]\s*['"][^'"\s]{16,}['"]/i],
]

const walk = (dir) => {
  const hits = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    const stats = statSync(path)
    if (stats.isDirectory()) {
      if (!SKIP_DIRS.has(entry)) hits.push(...walk(path))
      continue
    }
    if (SKIP_FILES.has(entry) || entry.endsWith('.lock')) continue
    if (SKIP_PATHS.some((skip) => path.includes(skip))) continue
    let text
    try {
      text = readFileSync(path, 'utf8')
    } catch {
      continue
    }
    for (const [label, pattern] of PATTERNS) {
      const match = pattern.exec(text)
      if (match) hits.push(`${path}: ${label} (${match[0].slice(0, 40)}…)`)
    }
  }
  return hits
}

const hits = walk(process.cwd())
if (hits.length > 0) {
  console.error('Potentially sensitive values found:\n' + hits.join('\n'))
  process.exit(1)
}
console.log('No obvious credentials detected in the repository tree.')
