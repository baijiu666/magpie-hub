# magpie hub

把 GitHub 与 Gitee 上几位作者的公开 magpie 插件收进一个静态页面：插件原图标、作者头像、搜索、筛选、一键复制安装命令，托管在 GitHub Pages。

页面用 React 19 + Vite + Tailwind CSS v4 搭建，组件来自 shadcn/ui。数据由 `scripts/build.mjs` 生成，页面只读构建产物。

## 本地开发

需要 Node.js 20.19+ 或 22.12+（与 Vite 8 一致）。

```bash
npm install
GITHUB_TOKEN=$(gh auth token) npm run data
npm run dev
```

PowerShell 写法：

```powershell
$env:GITHUB_TOKEN = gh auth token; npm run data
```

`npm run data` 读取 `config.json` 的 `sources`，写入：

| 路径 | 内容 |
|---|---|
| `public/data/plugins.json` | 作者、插件、摘要、星数、安装命令 |
| `public/data/versions.json` | magpie 最新版与稳定版 |
| `public/data/icons/` | 插件图标，最长边不超过 96px |
| `public/data/authors/` | 64px 作者头像 |
| `public/owner.png` | 站点图标，取第一个 GitHub 来源的头像 |

`GITHUB_TOKEN` 可省略，但 GitHub API 的匿名限额更低。

## 构建与预览

```bash
npm run build    # tsc --noEmit && vite build，产物在 dist/
npm run preview  # 本地预览 dist/
```

`npm run typecheck` 只做 TypeScript 检查。

## 配置

`config.json`：

| 字段 | 作用 |
|---|---|
| `title` | 站点名（顶栏） |
| `heading` | 首页标题 |
| `sources` | 来源列表，`{provider, owner}`；`provider` 为 `github` 或 `gitee` |
| `include` | 强制收录；支持 `repo` 或 `owner/repo` |
| `exclude` | 排除；支持 `repo` 或 `owner/repo`，始终优先于 `include` |
| `liveOnLoad` | 打开页面时是否用 GitHub API 实时同步一次 |
| `gateSeconds` | 开屏公告倒计时秒数 |
| `repoUrl` | 页脚仓库链接 |
| `githubOAuthProxy` | GitHub 设备码授权中转地址；留空则隐藏授权按钮 |

仓库名以 `magpie-` 开头，或描述、topics 含 `magpie-plugin` / `magpie 插件`，才会收录；名称以 `dsh-` 开头的跳过。`include` 可以强制收录不满足这些条件的仓库。

`include` 与 `exclude` 都支持 `repo` 或 `owner/repo`，构建与页面端使用同一套匹配规则；`exclude` 命中时一定排除，`include` 只负责把不满足收录条件的仓库加进来。页面端实时同步得到的数据也先按这套规则过滤。

同一仓库名同时出现 fork 与非 fork 时，构建与页面端共用同一去重规则：只丢弃带 `fork: true` 标记且存在同名非 fork 的条目；没有同名非 fork 时保留。快照保留 `fork`（API 提供时还有 `forkOf`），旧快照缺少该字段时不会误删。当前 `iJetLi/magpie-trustoken-auth`、`iJetLi/magpie-magicrew-auth`、`MYCF711/magpie-cloudbase` 都按此规则跳过，不需要在 `exclude` 里重复写。上游不在 `sources` 里的 fork 会保留，例如 `iJetLi/magpie-Jet-Hub`。

版本号不再写在 `config.json`。`versions.json` 由构建从 `yetone/magpie-releases` 读取：`latest` 取版本号最大的非预发布 release，`stable` 取发布满 24 小时的 release 中版本号最大的一个；接口失败时沿用上一次的 `versions.json`，不会回退到写死的旧版本。

构建的失败保护：

- 来源列表或插件详情抓取失败时退出，不写残缺快照。确需写入时设 `MAGPIE_ALLOW_PARTIAL=1`。
- 新插件数低于上次的 70% 时退出，防止接口异常清空目录。确认无误时设 `MAGPIE_FORCE=1`。
- 发行列表失败时沿用上一次的 `versions.json`；图标或头像下载失败时优先沿用上次文件，npm 版本失败则留空。
- 构建脚本的网络请求 15 秒超时，失败后最多重试 3 次。

## 部署

`.github/workflows/pages.yml` 在 push 到 `main` 时构建并部署 GitHub Pages。首次使用时在仓库 **Settings → Pages → Source** 选 **GitHub Actions**。

`.github/workflows/refresh.yml` 定时重建快照：

- cron 为 `*/10 * * * *`。GitHub 可能延迟或跳过定时任务，不能保证 10 分钟一次。
- `public/data` 与 `public/owner.png` 都没有变化时不提交，也不触发部署。
- 有变化时先提交，再显式调用 `pages.yml`。用 `GITHUB_TOKEN` 产生的 push 不会触发其他 workflow，所以这一步不能省。
- 推送失败会 rebase 后重试，最多 3 次；部署调用也重试 3 次。
- `concurrency` 保证同一时间只有一个刷新任务。
- 手动运行可勾选 `force`，对应 `MAGPIE_FORCE=1`。

## 脚本

| 命令 | 作用 |
|---|---|
| `npm run data` | 重建 `public/data` 与 `public/owner.png` |
| `npm run push -- owner/repo` | 用 GitHub API 推送当前 HEAD；`git push` 不通时使用 |
| `npm run oauth-proxy` | 启动 GitHub 设备码授权中转 |
| `npm run check:responsive` | 用 Playwright 检查 320–1920px 横向溢出 |

`scripts/push.mjs` 通过 `gh auth token` 取凭证，把 HEAD 的 git 树打成一次提交，保留文件模式位，父提交取远端 HEAD；远端树一致时跳过；远端在提交期间前进时直接失败，不强制覆盖。未提交的改动不会上传，推送前先 commit。

`scripts/github-device-proxy.mjs` 的环境变量：

| 变量 | 默认值 | 作用 |
|---|---|---|
| `GITHUB_CLIENT_ID` | 无，必填 | OAuth App 的 client id，需启用 Device Flow |
| `ALLOW_ORIGIN` | `*` | CORS 允许的来源 |
| `HOST` | `127.0.0.1` | 监听地址；部署到服务器时按需改为 `0.0.0.0` |
| `PORT` | `8788` | 监听端口 |

启动后把地址填进 `config.json` 的 `githubOAuthProxy`，重新构建。留空时页面只显示 token 粘贴方式。

```bash
GITHUB_CLIENT_ID=xxx ALLOW_ORIGIN=https://baijiu666.github.io npm run oauth-proxy
```

`npm run check:responsive` 需要先启动 `npm run dev`，并安装浏览器：

```bash
npx playwright install chromium
npm run check:responsive
npm run check:responsive -- http://localhost:4173/?gate=0
```

## 页面说明

- 只收录公开仓库；私有仓库匿名接口读不到。
- 插件图标取自仓库的 `registry-entry.json` 或 `package.json` 的 `magpie.icon`，构建时把最长边缩到不超过 96px；源图更小则保持原尺寸。没有图标时用首字母渐变徽标。
- 作者头像（含 magpie 作者 yetone）在构建时下载到 `public/data/authors/`。
- 实时同步走匿名 GitHub API，每 IP 每小时 60 次；超限时页面提示并继续用快照。
- 响应式：手机单列、平板两列、桌面三列，320–1920px 无横向溢出。
- 开屏公告默认 10 秒倒计时，`?gate=1` 强制显示，`?gate=0` 跳过。

## 许可

[MIT](./LICENSE)。
