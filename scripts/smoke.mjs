/** Built-bundle smoke checks. Run after `pnpm build`. */

import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const requireHere = createRequire(import.meta.url)
const semver = requireHere('semver')
let passed = 0
const check = (name, fn) => {
  try {
    fn()
    passed += 1
    console.log(`  ok  ${name}`)
  } catch (error) {
    console.error(`FAIL  ${name}`)
    console.error(error)
    process.exitCode = 1
  }
}

console.log('== host half ==')
const manifest = requireHere('../package.json')
check('host core packages are peer-only', () => {
  for (const name of ['@deepseek-ai/dsh-api-remotes', '@deepseek-ai/dsh-settings', '@deepseek-ai/schemastery']) {
    assert.equal(manifest.dependencies?.[name], undefined)
    assert.ok(manifest.peerDependencies?.[name])
    assert.ok(manifest.devDependencies?.[name])
  }
})

check('DSH compatibility preflight accepts RC2 and its installed peer APIs', () => {
  assert.equal(manifest.version, '1.2.10')
  // DSH app-boot evaluates engines.dsh with includePrerelease enabled.
  const accepts = version => semver.satisfies(version, manifest.engines.dsh, { includePrerelease: true })
  for (const version of ['0.1.7-rc.1', '0.2.0-rc.2', '0.3.0-rc.2', '0.4.0-rc.2']) {
    assert.ok(accepts(version), `engines.dsh rejects ${version}`)
  }
  assert.equal(accepts('0.5.0-rc.1'), false, 'unverified next minor must remain excluded')
  for (const name of ['@deepseek-ai/cordis', '@deepseek-ai/dsh-api-remotes', '@deepseek-ai/dsh-settings', '@deepseek-ai/schemastery', 'react']) {
    const installed = JSON.parse(readFileSync(new URL('../node_modules/' + name + '/package.json', import.meta.url), 'utf8'))
    assert.ok(semver.satisfies(installed.version, manifest.peerDependencies[name]), `${name}@${installed.version} is outside its peer range`)
  }
})

check('manifest and installed DSH development packages agree', () => {
  for (const name of Object.keys(manifest.devDependencies).filter(name => name.startsWith('@deepseek-ai/dsh-'))) {
    assert.equal(manifest.devDependencies[name], '0.4.0-rc.2')
    const installed = JSON.parse(readFileSync(new URL('../node_modules/' + name + '/package.json', import.meta.url), 'utf8'))
    assert.equal(installed.version, manifest.devDependencies[name], name)
  }
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-api-remotes'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-api-session-controller'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-modules'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-chat'))
  assert.ok(!manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-runtime'))
})

check('both READMEs declare the manifest DSH range and release', () => {
  for (const file of ['README.md', 'README.en.md']) {
    const readme = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    assert.ok(readme.includes(manifest.engines.dsh))
    assert.match(readme, /DSH 0\.1\.7-rc\.1/)
    assert.match(readme, /DSH 0\.2\.0-rc\.2/)
    assert.match(readme, /DSH 0\.3\.0-rc\.2/)
    assert.match(readme, /DSH 0\.4\.0-rc\.2/)
    assert.match(readme, /version-v1\.2\.10/)
  }
})

const host = await import('../lib/index.js')
check('host exports volatile profile settings and opts out of generated page', () => {
  let configured
  const fiber = {}
  host.apply({
    inject: (services, callback) => {
      assert.deepEqual(services, ['settings'])
      callback({
        fiber,
        effect: fn => fn(),
        settings: { configure: (...args) => { configured = args; return () => {} } },
      })
    },
    fiber,
  })
  assert.deepEqual(configured, [{ auto: false }, fiber])
  const serialized = host.Config.toJSON()
  const fields = serialized.refs[serialized.uid].dict
  for (const name of ['language', 'enabled', 'keyHeight', 'keyGap', 'maxVisible']) {
    assert.equal(serialized.refs[fields[name]].meta.volatile, true)
  }
  assert.equal(serialized.refs[fields.keyHeight].meta.min, 1)
  assert.equal(serialized.refs[fields.keyHeight].meta.max, 4)
  assert.equal(serialized.refs[fields.keyGap].meta.min, 6)
  assert.equal(serialized.refs[fields.keyGap].meta.max, 18)
  assert.equal(serialized.refs[fields.maxVisible].meta.min, 5)
  assert.equal(serialized.refs[fields.maxVisible].meta.max, 40)
  assert.doesNotThrow(() => host.Config())
  assert.throws(() => host.Config({ keyHeight: 2.5 }))
  assert.throws(() => host.Config({ keyGap: 6.5 }))
  assert.throws(() => host.Config({ maxVisible: 20.5 }))
})

console.log('== client half ==')
globalThis.window = {
  __ModuleLoader__: { load: handoff => { globalThis.__handoff = handoff } },
  addEventListener: () => {},
  removeEventListener: () => {},
}
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ textContent: '', id: '' }),
  head: { appendChild: () => {} },
}

await import('../lib/client.js')
check('client bundle registers its handoff', () => {
  assert.equal(globalThis.__handoff.id, '@hjj345345/dsh-sm-context-piano')
  assert.equal(typeof globalThis.__handoff.factory, 'function')
})

const exports = globalThis.__handoff.factory(spec => {
  if (spec === 'react') return requireHere('react')
  if (spec === 'react/jsx-runtime') return requireHere('react/jsx-runtime')
  throw new Error(`unexpected require: ${spec}`)
})

check('client exposes the DSH plugin contract', () => {
  assert.deepEqual(exports.inject, ['sessions', 'uiConversation', 'locale', 'slots', 'remote', 'remote.settings'])
  assert.equal(typeof exports.apply, 'function')
})

let smokeScope
let settingsEntry = {
  ns: 'sm-context-piano', revision: 1,
  value: { language: 'zh', enabled: true, keyHeight: 2, keyGap: 12, maxVisible: 20 },
}
let onDocumentUpdated = () => {}
check('client binds profile settings and registers the settings page', () => {
  const localeRegistrations = []
  const slotRegistrations = []
  const sections = []
  let effects = 0
  exports.apply({
    effect: fn => { effects += 1; fn(); return () => {} },
    locale: {
      register: (namespace, dictionaries) => localeRegistrations.push([namespace, dictionaries]),
      bind: () => key => key,
    },
    sessions: {},
    uiConversation: {},
    remote: {
      settings: {
        describe: async () => ({ ok: true, value: { writable: true, namespaces: [settingsEntry] } }),
        mutate: async (ns, ops, revision) => {
          assert.equal(ns, 'sm-context-piano')
          assert.equal(revision, settingsEntry.revision)
          for (const op of ops) {
            if (op.op === 'set') settingsEntry = { ...settingsEntry, value: { ...settingsEntry.value, [op.path[0]]: op.value } }
            else settingsEntry = { ...settingsEntry, value: { ...settingsEntry.value, [op.path[0]]: { language: 'zh', enabled: true, keyHeight: 2, keyGap: 12, maxVisible: 20 }[op.path[0]] } }
          }
          settingsEntry = { ...settingsEntry, revision: settingsEntry.revision + 1 }
          onDocumentUpdated(ns, settingsEntry.revision)
          return { ok: true, value: settingsEntry }
        },
      },
      $on: (event, listener) => {
        assert.equal(event, 'settings/document-updated')
        onDocumentUpdated = listener
        return () => { onDocumentUpdated = () => {} }
      },
    },
    slots: {
      inject: (name, callback) => {
        assert.ok(['settings.section', 'conversation.session.header.actions'].includes(name))
        callback()
      },
      register: (options, component) => {
        slotRegistrations.push([options, component])
        if (options.id === 'sm-context-piano') sections.push([options, component])
        return () => {}
      },
    },
  })
  assert.equal(effects, 4)
  assert.equal(localeRegistrations[0][0], 'sm-context-piano')
  assert.equal(slotRegistrations.length, 2)
  assert.equal(sections.length, 1)
  assert.equal(sections[0][0].name, 'settings.section')
  assert.equal(sections[0][0].id, 'sm-context-piano')
  assert.equal(sections[0][0].order, 21)
  assert.equal(sections[0][0].label(), 'settings.nav')
  const scope = sections[0][0].inject().scope
  smokeScope = scope
  assert.equal(typeof scope.set, 'function')
  assert.equal(typeof scope.unset, 'function')
  assert.equal(typeof sections[0][1], 'function')
})

// Exercise the real Cordis dependency gate as well as the isolated apply contract.
// DSH exposes remote:settings; Cordis also accepts remote.settings as an alias.
const { Context } = requireHere('@deepseek-ai/cordis')
const clientContext = new Context()
const registeredSections = []
const remoteSettings = { describe: async () => ({ ok: true, value: { writable: true, namespaces: [] } }) }
const services = {
  sessions: {},
  uiConversation: {},
  locale: { register: () => () => {}, bind: () => key => key },
  slots: {
    inject: (_name, register) => register(),
    register: options => {
      if (options.name === 'settings.section') registeredSections.push(options)
      return () => {}
    },
  },
  remote: { settings: remoteSettings, $on: () => () => {} },
}
const disposers = Object.entries(services).map(([name, service]) => clientContext.provide(name, service))
const clientFiber = clientContext.plugin(exports)
await new Promise(resolve => setImmediate(resolve))
check('client waits for the settings namespace before registering its page', () => {
  assert.equal(registeredSections.length, 0)
})
disposers.push(clientContext.provide('remote:settings', remoteSettings))
try {
  await clientFiber
  check('RC2 Cordis activates the compiled client and registers its settings section', () => {
    assert.equal(registeredSections.length, 1)
    assert.equal(registeredSections[0].id, 'sm-context-piano')
    assert.equal(registeredSections[0].label(), 'settings.nav')
    assert.equal(typeof registeredSections[0].inject().scope.set, 'function')
  })
} finally {
  await clientFiber.dispose()
  for (const dispose of disposers.reverse()) dispose()
}

await new Promise(resolve => setImmediate(resolve))
check('settings remote reads and writes the profile entry', () => {
  assert.equal(smokeScope.getSnapshot().status, 'ready')
  assert.equal(smokeScope.getSnapshot().value.language, 'zh')
})
await smokeScope.set('language', 'en')
check('settings writes persist and publish the updated value', () => {
  assert.equal(settingsEntry.value.language, 'en')
  assert.equal(smokeScope.getSnapshot().value.language, 'en')
})
settingsEntry = { ...settingsEntry, revision: settingsEntry.revision + 1, value: { ...settingsEntry.value, language: 'zh-TW' } }
onDocumentUpdated('sm-context-piano', settingsEntry.revision)
await new Promise(resolve => setImmediate(resolve))
check('external profile edits refresh the client snapshot', () => {
  assert.equal(smokeScope.getSnapshot().value.language, 'zh-TW')
})

console.log(`\n${passed} smoke checks passed${process.exitCode === 1 ? ' (some failed)' : ''}`)
