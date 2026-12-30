# 开发和检查

在 Windows、Node.js 22 和 DSH 桌面版环境中，从本包根目录执行。运行插件只需随包的 client.js，检查脚本不会自动加载。源码仓库有 package-lock.json 时可用 npm ci，解包后无锁文件则使用 npm install --include=dev。依赖浏览器的测试需要 Playwright 与匹配的 Chromium。

```powershell
npm install --include=dev
npm install --no-save playwright
npx playwright install chromium
$env:STUDIO_DSH_EXE = 'C:\应用目录\DeepSeek Harness.exe'
npm run build
npm test
npm run test:ui
npm run verify
```

将示例路径改为实际安装路径。桌面内运行时默认使用宿主可执行文件。命令行测试优先读取环境变量，也检查常见安装目录和 PATH。

- test/assistant.test.js 验证 22 轮问答顺序、过期摘要过滤、无写入、无工具、无效输入与请求取消。test/ui.mjs 在隔离 DSH 内检查开合前后卡片位置、引用工具、未选模型拦截、连续追问、401 重试草稿保留、保存和取消后的重置。模拟服务会核对实际收到的请求。
- test/core.test.js 检查注册和执行限制、失败恢复、缓存、停用持久性、增删工具和重复验证。
- test/note-cache.test.js 覆盖跨预设复用、参数变化、字段重排和旧记录升级。可用 STUDIO_BROWSER_EXE 指定本机 Chromium 兼容浏览器。
- test/models.test.js 检查辅助模型路由、不回退主模型、状态码脱敏和固定口令。
- test/status.test.js 检查异常点位、新增提示和停用显示。
- test/web.mjs 启动临时 Web profile 和本机模拟分析服务。npm run test:web 仅运行接口、重启与隔离检查。test/browser.mjs 开启同一组检查以及 test/ui.mjs 的界面回归，使用中文界面。检查只有一个标记点时提示框能完整容纳文字、就绪读取、合并分析、组件折叠、缓存复用、临时助手、模拟服务返回 401 后重试和预设注册。STUDIO_PREVIEW 可选，设置为含目录的文件名前缀以保存截图。
- 界面测试检查标准角色样本、保存后的自建样本、左右等宽、标题可见与切换保留输入。可选用 STUDIO_SAMPLE_PATH、STUDIO_SAMPLE_NAME 和 STUDIO_SAMPLE_ID 指定受信任的本地插件目录、包名及含多行角色说明的预设 ID。该插件会在隔离 DSH 内实际加载。
- 最后单独运行 test/live.mjs，验证标准和候选实际请求中 write 的差异。本机探针使用临时目录，无需提供真实模型密钥。测试需要进程启动、目录联接和回环端口权限。
- 打包使用 npm pack。检查归档包含 docs、test、src、构建脚本与入口。不得包含用户配置、凭证、临时 profile 或本机预览文件。
- 若 DSH 升级，先核对桌面资源布局和注册接口。Web 模拟不能代表所有第三方插件、模型服务、主题或桌面专属工具。

## 翻译进度回归

运行 npm run test:ui。隔离服务先返回 401，验证错误提示不会自动收起。重试后检查首批 20 项与实际百分比、后续批次不替换首批说明节点、完成提示和缓存命中提示自动收起。测试只使用回环服务。

## 升级后手工复核注册行为

在隔离 profile 中使用测试预设并将 DSH 辅助模型指向回环模拟服务。逐项检查卡片、state 返回的 loaded 和 issue，以及新对话模式列表，避免仅凭磁盘上的 active 判断是否注册成功。

1. 验证后重启，环境不变时应恢复注册，手动停用的预设应保持停用。
2. 分别增删基础工具、仅改工具描述或标准预设原文，再重新加载插件。确认旧配置保留、预设未注册。核对开关并复验，确认成功后重新出现。
3. 仅改变会话附加工具，确认标准签名不变。验证进行中改变基础工具，确认第二次扫描拦截提交，旧版本未被覆盖。


## 发布前必查 · 商店预构建包

普通 push 只更新源码。GitHub 自动生成的源码压缩包不能代替商店安装包。本仓库未配置自动发包。开发中的每次提交无需发版，准备让商店用户安装新版时执行以下流程。

1. 更新 package.json 和 package-lock.json 的版本，核对最低 DSH 版本。运行上面的构建和测试，确认 client.js 与源码一致。提交发布内容并推送，记下提交号。
2. 在该提交的干净工作区执行 npm ci 和 npm pack。prepack 会自动运行 npm run build。检查包内的 package.json、cordis.patch.yml、index.js、client.js、src 和 locale，确认没有凭证、用户数据和本机配置。
3. 将生成的版本化 tgz 改名为 **dsh-preset-studio.tgz**，用临时 DSH_HOME 隔离试装，进入安装后的包目录运行 npm run verify。核实版本和无头验证结果，不要覆盖日常使用的插件。
4. 从同一提交建立对应的 vX.Y.Z 正式 Release，先在草稿附上同名安装包，再发布并设为 Latest。每个正式版都必须带该附件。保留历史版本，不覆盖旧标签。
5. 从[商店固定下载地址](https://github.com/2994650874-coder/dsh-preset-studio/releases/latest/download/dsh-preset-studio.tgz)重新下载，比对 SHA-256，并用全新的临时 DSH_HOME 试装。确认包内版本为新版本。商店链接不变时无需为换版重新投稿。已安装用户仍需执行更新。
