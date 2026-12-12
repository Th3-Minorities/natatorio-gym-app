// Writes the result of one path test job to the GitHub run summary (#187): the counts, the time, and every row that
// passed only on its retry, so a flaky row is visible instead of hidden by the retry.
// Usage: node scripts/paths-summary.mjs <paths-results.json> <job label>
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

const [file, label = 'path tests'] = process.argv.slice(2)
const out = process.env.GITHUB_STEP_SUMMARY
const write = (text) => (out ? appendFileSync(out, `${text}\n`) : process.stdout.write(`${text}\n`))

if (!file || !existsSync(file)) {
  write(`### ${label}\n\nNo results file: the run stopped before the tests finished.\n`)
  process.exit(0)
}

const report = JSON.parse(readFileSync(file, 'utf8'))
const flaky = []
const failed = []

function walk(suite, path) {
  const here = suite.title ? [...path, suite.title] : path
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      const name = `${[...here, spec.title].join(' › ')} (${test.projectName})`
      if (test.status === 'flaky') flaky.push(name)
      if (test.status === 'unexpected') failed.push(name)
    }
  }
  for (const child of suite.suites ?? []) walk(child, here)
}
for (const suite of report.suites ?? []) walk(suite, [])

const stats = report.stats ?? {}
const minutes = ((stats.duration ?? 0) / 60000).toFixed(1)
write(`### ${label}`)
write('')
write(`${stats.expected ?? 0} passed, ${stats.unexpected ?? 0} failed, ${stats.flaky ?? 0} passed only on retry, ${stats.skipped ?? 0} skipped, in ${minutes} min.`)
write('')
if (failed.length) {
  write('Failed:')
  for (const name of failed) write(`- ${name}`)
  write('')
}
if (flaky.length) {
  write('Passed only on the retry (flaky):')
  for (const name of flaky) write(`- ${name}`)
  write('')
}
