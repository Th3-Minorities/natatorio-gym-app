import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The screens' titles start at Mi cuenta's height (#338). Vitest empties CSS files, so the rules are read from disk.
const css = (file: string) => readFileSync(`src/user/${file}.css`, 'utf8')
const rules = (file: string) => [...css(file).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }))

describe('Screen titles', () => {
  it('leaves no extra top padding on Gimnasio or on Check In confirmed and ended', () => {
    const padding = (file: string, pattern: RegExp) => rules(file).filter(({ selector, body }) => pattern.test(selector) && /padding-top/.test(body))
    expect(padding('gym', /^\.gym \.user-content$/).some(({ body }) => /padding-top:\s*3\.125rem/.test(body))).toBe(false)
    expect(padding('checkIn', /check-in--(confirmed|ended)/)).toEqual([])
  })

  it('keeps the small bottom space on Gimnasio only, and the last card clear of the menu on the screens that scroll', () => {
    const body = (selector: string) => rules('gym').find((rule) => rule.selector === selector)?.body
    expect(body('.gym:not(.gym-content) .user-content')).toContain('padding-bottom: var(--spacing-4)')
    expect(body('.gym-content .user-content')).toContain('padding-bottom: calc(var(--spacing-20) + var(--spacing-24))')
    expect(rules('gym').filter(({ selector }) => selector === '.gym .user-content')).toEqual([])
  })

  it('gives every title with a back arrow Mi cuenta\'s size and line', () => {
    const rule = rules('user').find(({ selector }) => selector === '.user-content .user-account-heading h1')
    expect(rule?.body).toContain('font-size: var(--user-brand-size)')
    expect(rule?.body).toContain('line-height: var(--user-account-title-line)')
  })

  it('does not hide the top spacer on the privacy screen', () => {
    expect(rules('user').filter(({ selector }) => selector.includes('.user-app--privacy .user-top'))).toEqual([])
  })

  it('keeps each day chip whole', () => {
    const rule = rules('gym').find(({ selector }) => selector === '.gym-hours__days button')
    expect(rule?.body).toContain('white-space: nowrap')
  })
})
