---
name: xdy-cli
description: "使用 xdy-cli（小豆芽 CLI）查询团队、账号、账号趋势与作品数据，并解读平台 ID、状态位与各平台差异字段。当需要获取小豆芽团队/账号/趋势/作品数据，或解释 loginStatus、vipLevel、workType、publishType、teamRole、inviteApprovalMode 等状态位，或区分抖音/小红书/视频号/公众号/快手/哔哩哔哩/头条号/知乎/百家号/CSDN 等平台的账号与作品字段差异时使用。"
description_zh: "xdy-cli 使用方式与数据字段解读"
description_en: "Use xdy-cli and interpret platform status bits and per-platform data fields"
version: 1.0.5
allowed-tools:
  - Read
  - Bash
  - Grep
  - Glob
trigger: ["xdy-cli", "小豆芽", "账号数据", "作品数据", "账号趋势", "平台状态位", "open api", "xdy"]
---

# xdy-cli：使用与数据解读

xdy-cli 是访问小豆芽 Open API 的命令行工具，也提供 MCP stdio 模式。本 Skill 随 CLI 发布包分发，说明**怎么调**和**怎么看返回的数据**；每日首次使用前请先完成版本检查（见「使用前置」），CLI 升级方式见「获取与更新本 Skill」一节。

## 何时使用

- 需要拉取当前团队的团队信息、列表分组、可查看账号、账号趋势、作品数据
- 需要触发账号数据更新（`data update`）
- 拿到 JSON 后需要解释字段含义、状态位（登录/会员/角色/可见性等）
- 需要判断某平台是否有数据、某指标是否会出现、某字段为何为空

## 使用前置：每日首次检查更新（重要）

**每天首次使用 xdy-cli 前，先运行 `xdy-cli update` 完成版本检测与更新；如有新版本，务必等更新与 Skill 同步完成后再执行业务命令。**

```bash
xdy-cli update        # 每天首次使用前执行；无新版本时快速返回
```

- 无新版本：输出 `✓ 已是最新版本`，直接继续业务命令。
- 有新版：`xdy-cli update` 会自动把新版 Skill 文档同步到此前 `--dir` / `--global` 安装过的目录；若 Skill 是同步到**当前项目** `./.agents/skills` 的（无参数 `xdy-cli sync-skills`），需补跑一次 `xdy-cli sync-skills`。同步完成后重新读取本 Skill，再继续工作。
- 用 npm 升级的场景（`npm update -g @xiaodouyabuilder/xdy-cli`）不会自动同步 Skill，必须手动执行 `xdy-cli sync-skills --global`（或项目内 `xdy-cli sync-skills`）。
- 检查或更新失败（如离线）不影响已装 CLI 的使用，可直接执行业务命令，稍后补检查。
- 仅想检测不更新：`xdy-cli update --check`。
- 同一天内无需重复执行；不确定当天是否检查过时，执行一次即可。

## 六项能力总览

所有请求均为 **POST**，认证头为 `X-Access-Key`；身份与团队取自 AccessKey，**不接受团队切换参数**。

| 能力 | CLI 命令 | Open API 路径 | MCP Tool |
|------|----------|---------------|----------|
| 当前团队 | `team detail` | `/open-api/team/getTeamDetail` | `team_detail` |
| 列表分组 | `account groups` | `/open-api/accountList/getAccountList` | `account_groups` |
| 可查看账号 | `account list` | `/open-api/account/accountCenter/list` | `account_list` |
| 账号趋势 | `data account` | `/open-api/accountTrendData/getAccountTrendDataV2` | `data_account` |
| 作品数据 | `data works` | `/open-api/accountData/getAccountWorksV2` | `data_works` |
| 更新账号数据 | `data update` | `/open-api/accountData/updateAccountDateEventV2` | `data_update` |

> 数据中心支持 **10 个平台**：抖音(`3`)、小红书(`2`)、视频号(`8`)、公众号(`1`)、快手(`7`)、哔哩哔哩(`6`)、头条号(`5`)、知乎(`12`)、百家号(`10`)、CSDN(`43`)。其它 platformId 调 `data account` / `data works` 会拿不到解析结果。

## 认证与配置

```bash
# 方式一：初始化配置（写入 ~/.xdy-cli.yaml）
xdy-cli config init <ACCESS_KEY>

# 方式二：环境变量（AI Agent / CI 推荐）
export XDY_ACCESS_KEY="<ACCESS_KEY>"

# 方式三：单次覆盖
xdy-cli --access-key <ACCESS_KEY> team detail
```

- 环境变量：`XDY_ACCESS_KEY`、`XDY_BASE_URL`、`XDY_N_TOKEN`（网关鉴权，通常不用改）
- 优先级（高→低）：命令行 flag > 环境变量 > 配置文件 > 默认值
- 正式发行版锁定生产端点，隐藏 `--base-url`
- **不要把真实 AccessKey 写进日志、示例或提交记录**

## 推荐调用链

```
team detail  →  account groups  →  account list  →  data account / data works
                                                         ↑
                    仅在确需刷新时：data update（下发后稍后再查）
```

最省事的取数示例（**请始终用 `-f json` 并解析 `data` 字段**）：

```bash
xdy-cli -f json team detail
xdy-cli -f json account list --page-size 100
xdy-cli -f json data works --platform-id 2 --page-size 100
xdy-cli -f json data account --platform-id 3 --start-time 2026-08-01 --end-time 2026-08-31
```

## 输出协议（重要）

CLI 的 JSON 输出**固定为外层包装**，`data` 才是业务数据：

```json
{ "success": true, "command": "data works", "data": { ... } }
```

- 出错时：`{"success":false,"command":"...","error":"..."}` 且写入 **stderr**、进程退出码 **1**
- `-q` / `--quiet` 当前为**兼容保留参数**，不会去掉外层包装；解析时一律取 `data`
- `-f table` 只适合人看，字段被拍平、数组/嵌套值会变成 JSON 字符串，**Agent 请用 `-f json`**
- 分页接口的 `data` 是 Pager：`{"page":{"curPage","pageSize","totalSize","firstPage","lastPage","totalPage"},"data":[...],"dataSize":N}`

## 关键约束速查

| 约束 | 说明 |
|------|------|
| 日期权限 | 免费/过期：账号趋势 7 天、作品 7 天；有效付费：账号趋势 30 天、作品 90 天 |
| 日期含义 | 最近 N 天**含今天**，即 `[今天-(N-1), 今天]`，不是"任意区间内最多 N 天"；越界直接拒绝，不自动截断 |
| 默认日期 | 全不传时默认最近 7 天（`start=end-6`，`end=今天`） |
| 平台参数 | `data account` / `data works` 的 `--platform-id` 为**必填单值**；`account list` 的 `--platform-id` 可多值 |
| 分页 | `--page` ≥ 1，`--page-size` 1～100，默认 20 |
| 列表 ≠ 标签 | `--list-name` 来自 `account groups`；`--group-id` 是账号标签分组，**两者不要混用** |
| 更新语义 | `data update` 成功仅表示**已下发**，不代表采集完成；稍后再查，不要自动重复提交 |
| 命名易错 | 登录状态成功值是 `Succesed`（少一个 s），不是 `Successed` |

## 获取与更新本 Skill

Skill 文档随 CLI 发布包（OSS / npm）分发，安装后同步给 Agent 即可使用：

```bash
xdy-cli sync-skills --global               # 推荐：安装到 ~/.agents/skills 和检测到的 Agent 家目录
xdy-cli sync-skills                        # 同步到当前项目 ./.agents/skills/<skill-name>/
xdy-cli sync-skills --dir ~/.qoder/skills  # 自定义技能根目录
```

升级 CLI 时任选其一：

```bash
xdy-cli update                             # 推荐：检查并更新到最新版本（--check 仅检查不更新）
npm update -g @xiaodouyabuilder/xdy-cli    # 备选：npm 全局升级
```

- `xdy-cli update` 成功后会自动把新版 Skill 文档覆盖到此前同步过的目录（`--dir` 记录的根目录与 `--global` 安装过的目录都会重新同步），无需手动再同步；无参数 `xdy-cli sync-skills` 同步的**当前项目 `./.agents/skills` 不会被自动刷新**，需补跑一次。npm 升级不会自动同步，完成后需再执行一次 `xdy-cli sync-skills --global`（或项目内 `xdy-cli sync-skills`）。
- 随包分发的 `xdy-cli` Skill 会被同步；每个 skill 目录为**完整覆盖**，先清除目标 `<skill-name>/` 再写入，避免残留旧文件。
- `--global` 委派官方 `npx skills add -g`：由 `skills` 自动检测本机已安装的 Agent，先写入 canonical `~/.agents/skills/`，再软链到检测到的 Agent 家目录，需要 Node.js；若未检测到任何 Agent，`-y` 会沿用 `skills` 的默认行为选择全部支持的 Agent。
- 每个 `SKILL.md` 的 `version` 在打包时被绑定为 CLI 发布版本；若当前项目 `./.agents/skills` 的版本与运行中的 CLI 不一致，CLI 会在 stderr 提示重新执行 `xdy-cli sync-skills`。
- 重新加载 AI Agent 会话后生效。

## 数据解读入口

按需加载 references：

- **[references/cli-reference.md](references/cli-reference.md)** — 完整命令树、全部 flag、config、MCP 工具与参数、Pager 结构
- **[references/platform-and-status.md](references/platform-and-status.md)** — 平台 ID 映射表 + 全部状态位枚举语义
- **[references/account-trend-fields.md](references/account-trend-fields.md)** — `data account` 十平台指标差异（key/label/类型/聚合方式）
- **[references/works-fields.md](references/works-fields.md)** — `data works` 十平台字段来源差异、`extra` 白名单含义
- **[references/errors-and-limits.md](references/errors-and-limits.md)** — 错误码、认证失败、日期窗口与脱敏说明

## 三个最容易踩的坑

1. **`data works` 的 `workType` 大多是 `null`**：抖音、小红书无可见性口径，只有视频号有值（1=公开→0，3=私密→1）。
2. **`extra` 字段按平台各不相同**：只保留白名单内的数值指标，且不同平台出现的 key 不同（详见 `works-fields.md`）。
3. **账号趋势的指标是"按平台筛选后的集合"**：不同平台返回的 `key` 集合不同（7～21 项，如快手 7 / 百家号 16 / 小红书 21），且窗口内无数据的指标会被剔除；`label` 由统一白名单给出，但平台原生叫法可能不同（如平台侧"转发数"输出为"分享数"，知乎"赞同数"与"喜欢数"是两个指标）。
