import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// Read from disk: loading base.css through Vitest would apply it to every jsdom test.
const base = readFileSync('src/styles/base.css', 'utf8')

// jsdom draws no focus ring, so this checks the rules themselves.
it('keeps the focus ring on controls and drops it only on headings that a screen focuses by itself', () => {
  expect(base).toMatch(/^:focus-visible \{\s*outline: 2px solid var\(--primary\);/m)
  expect(base).toMatch(/^:where\(h1, h2, h3\)\[tabindex="-1"\]:focus-visible \{\s*outline: none;\s*\}/m)
})
