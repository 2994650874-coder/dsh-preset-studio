import { hostExe } from '../src/host.js'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, writeFile, symlink, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)('playwright')
const home = await mkdtemp(join(tmpdir(), 'studio-web-'))
const profile = join(home, 'profiles/web'),
  link = join(profile, 'node_modules/dsh-preset-studio')
const exe = hostExe()
const cli = join(dirname(exe), 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')
let sampleLink,
  child,
  browser,
  linked = false
const assistantRequests = []
let failed = false
const mock = createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const request = JSON.parse(Buffer.concat(chunks))
  const content = request.messages.at(-1).content
  if (failed || request.model === 'probe-1')
    return res
      .writeHead(401, { 'content-type': 'application/json' })
      .end(JSON.stringify({ error: { message: 'unavailable' } }))
  const helper = JSON.stringify(request.messages).includes('只读工具助手')
  if (helper) assistantRequests.push(request)
  const list = helper
    ? null
    : (typeof content === 'string' ? content : content[0].text) === 'Respond CHECK_OK'
      ? null
      : JSON.parse(typeof content === 'string' ? content : content[0].text)
  if (list && process.env.STUDIO_UI) await new Promise((resolve) => setTimeout(resolve, 950))
  const answer = helper
    ? '助手答复' + assistantRequests.length
    : !list
      ? 'CHECK_OK'
      : JSON.stringify(list.map((t) => ({ name: t.name, group: '样本', summary: '测试说明' })))
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const [delta, finish_reason] of [
    [{ role: 'assistant', content: answer }, null],
    [{}, 'stop'],
  ])
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'probe',
          model: 'probe',
          created: 1,
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    )
  res.end('data: [DONE]\n\n')
})
await new Promise((ok) => mock.listen(0, '127.0.0.1', ok))
try {
  await mkdir(dirname(link), { recursive: true })
  await symlink(process.cwd(), link, 'junction')
  linked = true
  const samplePath = process.env.STUDIO_SAMPLE_PATH
  const sampleName = process.env.STUDIO_SAMPLE_NAME
  if (samplePath && sampleName) {
    const target = join(profile, 'node_modules', sampleName)
    await mkdir(dirname(target), { recursive: true })
    await symlink(samplePath, target, 'junction')
    sampleLink = target
  }
  await writeFile(
    join(profile, 'package.json'),
    JSON.stringify({
      name: 'dsh-profile-web',
      private: true,
      dependencies: {
        ...(sampleLink ? { [sampleName]: 'link:' + samplePath } : {}),
        'dsh-preset-studio': 'link:' + process.cwd(),
      },
      dsh: {
        profile: {
          bundles: [
            '@deepseek-ai/dsh-base',
            '@deepseek-ai/dsh-web-app',
            'dsh-preset-studio',
            ...(sampleLink ? [sampleName] : []),
          ],
        },
      },
    }),
  )
  await writeFile(
    join(profile, 'cordis.patch.yml'),
    JSON.stringify([
      {
        id: 'auxiliary-model',
        config: { model: { provider: 'probe', model: 'probe' } },
      },
      {
        id: 'llm-pi-ai',
        config: {
          providers: {
            probe: {
              api: 'openai-completions',
              baseURL: 'http://127.0.0.1:' + mock.address().port + '/v1',
              apiKeyEnv: 'DSH_PROBE_KEY',
              models: [
                'DeepSeek-V4.1-Flash',
                'DeepSeek-V4-Pro',
                'Very-long-model-name-for-overflow',
                'Model-A',
                'Model-B',
                'Model-C',
                'Model-D',
              ].map((name, i) => ({
                id: i ? 'probe-' + i : 'probe',
                name,
                contextWindow: 65536,
                maxTokens: 4096,
              })),
            },
          },
        },
      },
    ]),
  )
  async function launch() {
    child = spawn(exe, ['--expose-internals', cli, 'web', '--no-open', '--port', '0'], {
      cwd: home,
      env: {
        ...process.env,
        DSH_PROBE_KEY: 'dummy',
        ELECTRON_RUN_AS_NODE: '1',
        DSH_HOME: home,
      },
      windowsHide: true,
    })
    let url,
      logs = ''
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (buf) => {
        logs += buf.toString()
        url ??= logs.match(/http:\/\/(?:127\.0\.0\.1|localhost):\d+\/\?token=[\w-]+/)?.[0]
      })
    for (let i = 0; i < 100 && !url && child.exitCode == null; i++)
      await new Promise((r) => setTimeout(r, 200))
    if (!url) throw Error(logs.replace(/token=[\w-]+/g, '').slice(-1000))
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.STUDIO_BROWSER_EXE || undefined,
    })
    const page = await browser.newPage({
      locale: 'zh-CN',
      viewport: { width: 1160, height: 820 },
    })
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => console.log('UI error', e.message.slice(0, 180)))
    await page.goto(url)
    await page.waitForLoadState('networkidle')
    const api = (action, body) =>
      page.evaluate(
        async (data) => {
          const r = await fetch('/api/preset-studio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
          })
          const text = await r.text()
          if (!r.ok) throw Error(r.status + ' ' + text.slice(0, 240))
          return JSON.parse(text)
        },
        { action, body },
      )
    return { page, api }
  }
  if (process.env.STUDIO_UI) {
    const dir = join(home, 'preset-studio')
    await mkdir(dir, { recursive: true })
    const records = [1, 2].map((i) => {
      const id = 'studio-' + String(i).repeat(36)
      return { id, active: { id, name: '环境样本' + i, signature: 'stale', deny: [] }, baseline: ['gone'] }
    })
    await writeFile(join(dir, 'settings.json'), JSON.stringify({ records, notes: {} }))
  }
  let { page, api } = await launch()
  try {
    if (process.env.STUDIO_UI) {
      const n = page.locator('.studio-notice')
      await n.waitFor({ timeout: 16000 })
      assert.equal(await n.count(), 1)
      assert.match(await n.innerText(), /2 个预设/)
      assert.match(await n.innerText(), /请复检预设插件/)
      assert.match(await n.innerText(), /环境样本1/)
      if (await page.getByText('继续', { exact: true }).count())
        await page.getByText('继续', { exact: true }).first().click()
      await page.keyboard.press('Escape')
      await n.getByText('前往预设管理器 ›').click()
      await page.locator('.ps-root #add').waitFor()
      await n.waitFor({ state: 'detached' })
      for (const r of (await api('state')).records) await api('remove', { id: r.id })
      assert.equal(await api('notice'), null)
      const simulate = (detail) =>
        page.evaluate((detail) => window.dispatchEvent(new CustomEvent('studio:notice', { detail })), detail)
      for (const kind of ['api', 'register']) {
        await simulate({ kind, count: 1 })
        await page.locator('.studio-notice.' + kind).waitFor()
        await n.getByLabel('关闭预设提醒').click()
        await simulate({ kind, count: 1 })
        assert.equal(await n.count(), 0)
        await simulate(null)
      }
      console.log('Combined notice and DSH settings navigation passed')
      await page.reload()
      await page.waitForLoadState('networkidle')
    }
    const items = await api('samples')
    console.log(
      'samples',
      items.map((i) => [i.id, i.text.length]),
    )
    if (sampleLink) assert(items.some((i) => i.id === process.env.STUDIO_SAMPLE_ID && i.text.includes('\n')))
    assert.match(items.find((i) => i.id === 'standard').text, /coding agent/)
    const state = await api('state')
    console.log('standard', state.tools.length, state.plugins.length)
    assert.ok(state.tools.some((t) => t.name === 'write'))
    assert.ok(
      state.tools.some((t) => t.parametersHash),
      '宿主未提供工具参数',
    )
    assert.equal(state.model, null)
    assert.deepEqual(await api('ready'), { ready: true })
    const analysis = { provider: 'probe', model: 'probe' }
    failed = true
    assert.match((await api('analyze')).serviceError, /HTTP 401/)
    failed = false
    if (process.env.STUDIO_UI) {
      const click = (text) => page.getByText(text, { exact: true }).first().click()
      if (await page.getByText('继续', { exact: true }).count()) await click('继续')
      await page.waitForTimeout(650)
      await page.keyboard.press('Escape')
      await click('插件')
      await page.waitForTimeout(500)
      await click('预设管理器')
      await page.locator('.ps-root #add').click()
      const button = page.locator('.ps-root .analyze')
      failed = true
      await button.click()
      await page.locator('.ps-root .badTest').waitFor()
      await page.waitForTimeout(1250)
      assert(await page.locator('.ps-root .badTest').isVisible())
      failed = false
      await button.click()
      const hint = page.locator('.ps-root .translation')
      await hint.getByText('正在翻译中 · 0%', { exact: true }).waitFor()
      const total = state.tools.length + state.components.length
      await hint.getByText('正在翻译中 · ' + Math.floor(2000 / total) + '%', { exact: true }).waitFor()
      const first = await page.locator('.ps-root .card p span').first().elementHandle()
      assert.equal(await page.locator('.ps-root .card p span').count(), 20)
      await first.evaluate((n) => {
        n.mutations = 0
        new MutationObserver(() => n.mutations++).observe(n, {
          subtree: true,
          childList: true,
          characterData: true,
        })
      })
      await hint.getByText('翻译完成 · 100%').waitFor({ timeout: 20000 })
      await hint.waitFor({ state: 'hidden' })
      assert(await first.evaluate((n) => n.isConnected && n.mutations === 0))
      await click('取消')
      console.log('Saved batches and stable cards passed')
    } else await api('analyze')
    const analyzed = await api('state')
    assert.ok(analyzed.components.length && analyzed.components.every((t) => t.note))
    assert.ok(analyzed.tools.every((t) => t.note))
    assert.ok((await api('analyze')).duplicate)
    console.log('Analysis passed')
    const r = await api('verify', {
      name: '受限预设',
      deny: ['write'],
      prompt: 'Test instruction',
      signature: state.signature,
    })
    console.log(r)
    assert.equal(r.progress.percent, 100)
    assert.equal((await api('state')).records[0].loaded, true)
    const next = await api('verify', {
      id: r.id,
      name: '第二版',
      deny: ['ask_user_question', 'read', 'pwsh'],
      prompt: '测试新的说明',
      signature: state.signature,
    })
    console.log('edit', next.progress)
    assert.equal(next.progress.percent, 100)
    const draft = await api('draft', {
      id: r.id,
      name: '未验证',
      deny: [],
      signature: state.signature,
    })
    const saved = (await api('state')).records[0]
    assert.equal(saved.active.name, '第二版')
    assert.equal(saved.draft.name, '未验证')
    await browser.close()
    const end = once(child, 'exit')
    child.kill()
    await end
    ;({ page, api } = await launch())
    const after = await api('state')
    assert.deepEqual(after.model, analysis)
    assert.ok([...after.tools, ...after.components].every((t) => t.note))
    const restored = (await api('state')).records[0]
    console.log('restart', restored.loaded, restored.issue)
    assert.equal(restored.loaded, true)
    await api('remove', { id: r.id })
    assert.equal((await api('state')).records.length, 0)
    if (process.env.STUDIO_UI)
      await (await import('./ui.mjs')).check(page, api, assistantRequests, (v) => (failed = v))
  } catch (e) {
    throw e
  }
} finally {
  mock.close()
  mock.closeAllConnections()
  await browser?.close()
  if (child && child.exitCode === null) {
    const end = once(child, 'exit')
    child.kill()
    await end
  }
  if (sampleLink) await unlink(sampleLink)
  if (linked) await unlink(link)
  await rm(home, { recursive: true, force: true, maxRetries: 6 })
}
