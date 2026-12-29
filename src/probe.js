import { hostExe } from './host.js'
import { mkdtemp, mkdir, writeFile, rm, symlink, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'

const run = promisify(execFile)
const source = fileURLToPath(new URL('../', import.meta.url))
export async function probe(p, report = () => {}, respond) {
  const exe = hostExe()
  const mods = join(dirname(exe), 'resources/app.asar/dsh/node_modules/@deepseek-ai')
  const cli = join(mods, 'dsh-desktop-host/lib/cli.js')
  const root = await mkdtemp(join(tmpdir(), 'preset-check-'))
  const home = join(root, 'home'),
    profile = join(home, 'profiles/headless'),
    cwd = join(root, 'empty')
  const link = join(profile, 'node_modules/dsh-preset-studio')
  let linked = false
  const requests = []
  let reply, modelError
  const server = createServer(async (req, res) => {
    const parts = []
    for await (const chunk of req) parts.push(chunk)
    if (!req.url.endsWith('/chat/completions')) return res.writeHead(404).end()
    let payload
    try {
      payload = JSON.parse(Buffer.concat(parts))
    } catch {
      return res.writeHead(400).end()
    }
    requests.push(payload)
    if (respond && payload.tools?.length && JSON.stringify(payload.messages).includes('Respond CHECK_OK')) {
      reply ??= (async () => {
        const signal = AbortSignal.timeout(22000)
        try {
          const text = await Promise.race([
            respond(signal),
            new Promise((_, reject) =>
              signal.addEventListener('abort', () => reject(signal.reason), {
                once: true,
              }),
            ),
          ])
          if (typeof text !== 'string' || !text.trim()) throw Error()
          if (text.trim() !== 'CHECK_OK') modelError = '模型未按要求回复 CHECK_OK，请更换模型后重试'
        } catch (cause) {
          modelError = new Error('测试模型不可用', { cause: signal.aborted ? signal.reason : cause })
        }
      })()
      await reply
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const [delta, finish_reason] of [
      [
        {
          role: 'assistant',
          content: modelError ? 'CHECK_FAILED' : 'CHECK_OK',
        },
        null,
      ],
      [{}, 'stop'],
    ])
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'check',
            object: 'chat.completion.chunk',
            created: 1,
            model: 'probe',
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          '\n\n',
      )
    res.end('data: [DONE]\n\n')
  })
  try {
    await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok))
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([k]) =>
          /^(path|windir|systemroot|comspec|temp|tmp|pathext|localappdata|appdata|userprofile|programfiles|systemdrive)$/i.test(
            k,
          ),
        ),
      ),
      ELECTRON_RUN_AS_NODE: '1',
      DSH_HOME: home,
      DSH_PROBE_KEY: 'dummy',
    }
    const options = {
      cwd,
      env,
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 4194304,
    }
    await mkdir(cwd)
    await mkdir(dirname(link), { recursive: true })
    await symlink(source, link, 'junction')
    linked = true
    await writeFile(
      join(profile, 'package.json'),
      JSON.stringify({
        name: 'dsh-profile-headless',
        private: true,
        dependencies: { 'dsh-preset-studio': 'link:' + source },
        dsh: {
          profile: {
            bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless'],
          },
        },
      }),
    )
    const config = [
      { id: 'agent-preset-registry', config: { default: p.id } },
      {
        id: 'agent-default-model',
        config: { provider: 'probe', model: 'probe' },
      },
      {
        id: 'llm-pi-ai',
        config: {
          providers: {
            probe: {
              api: 'openai-completions',
              baseURL: 'http://127.0.0.1:' + server.address().port + '/v1',
              apiKeyEnv: 'DSH_PROBE_KEY',
              models: [
                {
                  id: 'probe',
                  name: 'Probe',
                  contextWindow: 65536,
                  maxTokens: 512,
                },
              ],
            },
          },
        },
      },
      {
        insert: [
          {
            id: 'studio-probe',
            name: 'dsh-preset-studio',
            config: { probe: p },
          },
        ],
      },
    ]
    report(40, '读取宿主的标准预设')
    const { stdout: standard } = await run(
      exe,
      [
        '-e',
        "process.stdout.write(require('fs').readFileSync(process.argv[1],'utf8'))",
        join(mods, 'dsh-web-app/presets/standard.patch.yml'),
      ],
      options,
    )
    const disabled =
      'tool-bash tool-pwsh tool-jobs tool-fs tool-fs-search skill-filesystem tool-skill command-goal tool-goal plan-mode compaction-basic command-compact tool-result-pruner tool-subagent-control tool-subagent tool-subagent-fork workflow-ptc tool-workflow agent-instructions tool-todo tool-web'
        .split(' ')
        .map((id) => ({ id, disabled: true }))
    await writeFile(
      join(profile, 'cordis.patch.yml'),
      standard.replace(
        /^(          - id: (?:tool-cordis|tool-plugin-manager)\r?\n +name: [^\n]+\n)(?: +disabled: [^\n]+\n)?/gm,
        '$1            disabled: true\n',
      ) +
        '\n' +
        [...disabled, ...config].map((o) => '- ' + JSON.stringify(o)).join('\n'),
    )
    report(50, '挂载预设并发送本地测试请求')
    const { stdout, stderr } = await run(
      exe,
      ['--expose-internals', cli, 'headless', '--json', 'Respond CHECK_OK'],
      options,
    )
    if (modelError) throw typeof modelError === 'string' ? Error(modelError) : modelError
    if (respond && !reply) throw Error('无头请求未到达测试模型')
    report(65, '检查实际工具和角色说明')
    const final = stdout
      .trim()
      .split('\n')
      .filter((l) => l.startsWith('{'))
      .map((l) => JSON.parse(l))
      .find((x) => x.type === 'final')

    const marker = stderr.match(/STUDIO_CHECK (\{[^\n]*\})/)
    if (
      !marker ||
      final?.text !== 'CHECK_OK' ||
      requests.filter((r) => JSON.stringify(r.messages).includes('Respond CHECK_OK') && r.tools?.length)
        .length < 1
    )
      throw Error('无头请求未完成或预设未挂载')
    const { before, after } = JSON.parse(marker[1])
    const actual = requests.find(
      (r) => r.tools?.length && JSON.stringify(r.messages).includes('Respond CHECK_OK'),
    )
    const names = (actual.tools ?? []).map((t) => t.function.name)
    if (names.some((n) => !after.includes(n) || p.deny.includes(n)) || after.some((n) => !names.includes(n)))
      throw Error('实际请求工具与预设不一致')
    if (p.prompt && !JSON.stringify(actual.messages).includes(JSON.stringify(p.prompt).slice(1, -1)))
      throw Error('请求未携带角色说明')
    return {
      count: names.length,
      checked: p.deny.filter((n) => before.includes(n)),
      hostOnly: p.deny.filter((n) => !before.includes(n)),
    }
  } finally {
    server.close()
    server.closeAllConnections()
    if (linked) await unlink(link)
    await rm(root, { recursive: true, force: true, maxRetries: 4 })
  }
}
