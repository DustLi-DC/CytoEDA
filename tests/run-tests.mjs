// Keep both working-directory and import.meta.url paths inside one disposable checkout.
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const root = resolve(import.meta.dirname, '..')
const work = mkdtempSync(join(tmpdir(), 'cytoeda-npm-test-'))

try {
  const data = join(work, 'backend', 'data')
  mkdirSync(data, {recursive: true})
  mkdirSync(join(work, 'tests'))
  for (const dir of ['src', 'data']) {
    cpSync(join(root, dir), join(work, dir), {recursive: true, dereference: true})
  }
  for (const name of ['package.json', 'backend/schema.sql', 'backend/build.mjs', 'backend/lookup.mjs']) {
    copyFileSync(join(root, name), join(work, name))
  }
  for (const name of readdirSync(join(root, 'tests'))) {
    if (name.endsWith('.mjs')) {
      copyFileSync(join(root, 'tests', name), join(work, 'tests', name))
    }
  }

  const db = join(root, 'backend/data/cytoeda.db')
  const copy = join(data, 'cytoeda.db')
  const haveDb = existsSync(db)
  if (haveDb) copyFileSync(db, copy)

  // The copied builder resolves its own data directory, never the project's.
  const {build} = await import(pathToFileURL(join(work, 'backend/build.mjs')))
  await build()
  // A fresh checkout can run the suite without a production database.
  const source = haveDb ? db : join(data, 'fixtures.db')
  if (!haveDb) copyFileSync(source, copy)
  const digest = createHash('sha256').update(readFileSync(source)).digest('hex')

  const result = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), 'tests/*.test.mjs'], {
    cwd: work,
    env: {...process.env, TMPDIR: work, TEMP: work, TMP: work, CYTOEDA_TEST_SHA256: digest},
    stdio: 'inherit'
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} finally {
  rmSync(work, {recursive: true, force: true, maxRetries: 3})
}
