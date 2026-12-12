import { appendFileSync } from 'node:fs'
import type { Reporter, TestCase } from '@playwright/test/reporter'

// Lists in the GitHub job summary every test that failed and then passed on a retry, so a retry never hides a flaky test.
export default class FlakySummary implements Reporter {
  private flaky = new Set<string>()

  onTestEnd(test: TestCase) {
    if (test.outcome() === 'flaky') this.flaky.add(`${test.parent.project()?.name}: ${test.titlePath().slice(2).join(' › ')}`)
  }

  onEnd() {
    const summary = process.env.GITHUB_STEP_SUMMARY
    if (!summary || this.flaky.size === 0) return
    appendFileSync(summary, `### Flaky tests (passed only on a retry)\n\n${[...this.flaky].map((title) => `- ${title}`).join('\n')}\n`)
  }
}
