# CLI 命令与输出参考

> 对应 `xdy-cli`（Go / Cobra）。所有业务请求为 POST，携带 `X-Access-Key`。

## 命令树

```
xdy-cli
├── team
│   └── detail                    获取当前团队详情
├── account
│   ├── groups                    获取可查看的列表分组
│   └── list                      分页获取可查看账号
├── data
│   ├── account                   账号维度趋势数据
│   ├── works                     作品维度数据
│   └── update                    向在线客户端下发数据更新任务
├── config
│   ├── init <access_key>         快速初始化
│   ├── set <key> <value>         设置单项
│   ├── get <key>                 读取单项
│   └── show                      显示全部
├── update [--check]              检查/执行 CLI 自更新（并覆盖 Skill 文档）
├── sync-skills [--global|--dir]  同步配套 Skill 文档到 AI Agent 目录
├── mcp                           启动 MCP Server（stdio）
├── help                          帮助
└── completion                    生成 shell 补全（Cobra 内置）
```

## 全局 flags

| Flag | 简写 | 默认 | 说明 |
|------|------|------|------|
| `--format` | `-f` | `json` | 输出格式：`json` \| `table` |
| `--quiet` | `-q` | false | **兼容保留参数**，当前不改变输出结构 |
| `--access-key` | | | 单次指定 AccessKey，覆盖配置与环境变量 |
| `--base-url` | | | 自定义 API 地址（正式发行版隐藏） |
| `--version` | | | 打印版本 |

## 环境变量与优先级

优先级（高→低）：**命令行 flag → 环境变量 → 配置文件 → 默认值**。

| 变量 | 说明 |
|------|------|
| `XDY_ACCESS_KEY` | Open API 授权 AccessKey |
| `XDY_BASE_URL` | 自定义 API 基础地址 |
| `XDY_N_TOKEN` | 网关统一鉴权 Token（有内置默认值，通常无需设置） |

正式（prod）发行版强制生产端点，忽略 `--base-url` 与配置文件中的环境项。

## 各命令参数

### 通用查询参数（分页接口）

`account list`、`data account`、`data works` 支持：

| Flag | 类型 | 默认 | 说明 |
|------|------|------|------|
| `--page` | int | 1 | 页码，必须 ≥ 1 |
| `--page-size` | int | 20 | 每页数量，1～100 |
| `--name` | string | | 账号名称关键字 |
| `--list-name` | 多值 | | 可查看列表名称（来自 `account groups`） |
| `--group-id` | 多值 | | 账号标签分组 ID（**不是列表 UUID**） |

多值参数支持**重复传参**或**逗号分隔**，最终以 JSON 数组发送。

### `team detail`

无业务入参，请求体 `{}`。

### `account groups`

无业务入参，请求体 `{}`。返回列表分组数组（见下）。

### `account list`

除通用参数外：

| Flag | 类型 | 说明 |
|------|------|------|
| `--platform-id` | 多值 int | 按平台 ID 筛选，可多选 |
| `--operator-id` | string | 账号中心运营人筛选 |
| `--login-status` | string | 登录状态筛选，如 `Succesed` / `Never` |

响应中的 `listUuid` / `listName` 表示账号所属的可查看列表；不再返回运营人、标签分组、登录失败原因、登录过期时间、置顶、绑定类型和更新时间。

### `data account` / `data works`

| Flag | 类型 | 必填 | 说明 |
|------|------|------|------|
| `--platform-id` | int | ✅ | **单值**平台 ID，支持：1=公众号、2=小红书、3=抖音、5=头条号、6=哔哩哔哩、7=快手、8=视频号、10=百家号、12=知乎、43=CSDN |
| `--account-id` | 多值 | | 账号业务 ID |
| `--list-uuid` | 多值 | | 可查看列表 UUID |
| `--operator-nr-id` | 多值 | | 运营人 nrId |
| `--start-time` | string | | 开始日期 `yyyy-MM-dd` |
| `--end-time` | string | | 结束日期 `yyyy-MM-dd` |

`data account` 额外：

| Flag | 类型 | 默认 | 说明 |
|------|------|------|------|
| `--trend-flag` | int | `0` | `0` 仅返回指标计算值；`1` 返回每个指标的趋势曲线点 |

`data works` 额外：

| Flag | 类型 | 说明 |
|------|------|------|
| `--title` | string | 作品标题/描述关键字 |
| `--publish-type` | string | `Video` \| `Picture` |

日期为空时的默认：`end=今天`，`start=end-6`（即最近 7 天）。本地先校验格式与 `start ≤ end`，权限窗口由服务端判定。

### `data update`

| Flag | 类型 | 说明 |
|------|------|------|
| `--all` | bool | 更新当前团队全部可更新账号，与 `--account-id` **互斥** |
| `--account-id` | 多值 | 指定账号，与 `--all` **互斥** |

- 必须显式选择 `--all` 或非空 `--account-id`，二者不可同时使用，也不可都不传。
- `source` 由 CLI 固定标记为 `cli`，没有对应 flag，无需填写。
- 服务端把 `type` 归一为 `"0"`（全部）/ `"1"`（指定），并下发 `AccountDataPullV2` 事件。
- 成功返回：`{"status":"submitted","accountCount":N,"message":"已下发，客户端采集需要时间，请稍后查询账号或作品数据"}`；**不代表采集完成**，无 taskId、无进度接口、不自动重试。
- 注意 `xdy-cli update` 是 CLI 自更新，与 `xdy-cli data update` 完全不同。

### `sync-skills`

把随发布包分发的全部 Skill 文档（`SKILL.md` + `references/` + `templates/`）同步给 AI Agent。

| Flag | 类型 | 默认 | 说明 |
|------|------|------|------|
| `--global` | bool | false | 安装到全局：`~/.agents/skills/` 及检测到的 Agent 家目录（委派 `npx skills add -g`，需 Node.js） |
| `--dir` | string | | 自定义技能根目录，实际写入 `<dir>/<skill-name>/`；与 `--global` 互斥 |

- 无任何 flag：写入**当前项目** `./.agents/skills/<skill-name>/`，随项目提交、团队共享。
- `--global`（推荐）：委派官方 `npx skills add <暂存目录> -g -s '*' -y`，由 `skills` 自动检测本机已安装的 Agent，先落到 canonical `~/.agents/skills/`，再软链到检测到的 Agent 家目录（`~/.claude/skills`、`~/.qoder/skills`、`~/.codex/skills` 等）；缺少 `npx` 时直接报错并提示安装 Node.js。若未检测到任何 Agent，`-y` 会沿用 `skills` 的默认行为选择全部支持的 Agent。
- `--dir`：写入指定根目录，并记录到 `~/.xdy-cli/skills-targets.json`；`xdy-cli update` 会刷新这些目录（`--global` 安装过的目录同样会重新同步）。
- 项目/`--dir` 写为**完整覆盖**：先删除目标 `<skill-name>/` 再写入，确保不残留旧文件。
- 文档来源查找顺序：二进制同级 `skills/` → 上一级 `skills/`（npm 包内）→ `~/.xdy-cli/skills/`。
- 若找不到来源，`sync-skills` 会下载当前 CLI 版本的发布包并自动重建 `~/.xdy-cli/skills/`；下载或恢复失败时返回具体原因并提示重新安装。
- **版本对应**：打包时每个 `SKILL.md` 的 `version` 会被 `build.sh` 覆写为 CLI 发布版本，因此 release 内 Skill 版本 ≡ CLI 版本。
- **过期检测**：`--dir` / `--global` 的目标根目录与同步版本记录在 `~/.xdy-cli/skills-targets.json`；默认（项目）方式不记录状态，若当前目录 `./.agents/skills` 的版本与运行中的 CLI 不一致，CLI 会在 stderr 提示运行 `xdy-cli sync-skills`。

```bash
xdy-cli sync-skills --global               # 推荐：安装到 ~/.agents/skills 和检测到的 Agent 家目录
xdy-cli sync-skills                        # 同步到当前项目 ./.agents/skills/<skill-name>/
xdy-cli sync-skills --dir ~/.qoder/skills  # 自定义技能根目录
```

## config 命令

配置文件：`~/.xdy-cli.yaml`

| 命令 | 说明 |
|------|------|
| `config init <access_key>` | 快速初始化配置（设置 AccessKey） |
| `config set <key> <value>` | key ∈ `access_key`、`base_url`、`format` |
| `config get <key>` | 读取单项 |
| `config show` | 显示全部配置 |

`access_key` 展示时脱敏为 `前4...后4 (N chars)`。正式发行版不允许 `set base_url`。

## MCP 模式

`xdy-cli mcp` 通过 stdin/stdout 提供 JSON-RPC，stdout 仅用于协议输出，认证沿用根命令解析出的配置（`XDY_ACCESS_KEY` 或 `--access-key`）。

六个工具及其参数（**复数筛选字段为 JSON 数组，不是逗号分隔字符串**）：

| Tool | 参数 |
|------|------|
| `team_detail` | 无 |
| `account_groups` | 无 |
| `account_list` | `page`、`page_size`、`name`、`list_names`、`group_ids`、`platform_ids`、`operator_id`、`login_status` |
| `data_account` | `platform_id`（必填）、`page`、`page_size`、`name`、`list_names`、`list_uuids`、`group_ids`、`account_ids`、`operator_nr_ids`、`start_time`、`end_time`、`trend_flag`（0=仅计算数据，1=返回趋势详情） |
| `data_works` | 与 `data_account` 相同，但不支持 `trend_flag`；另加 `title`、`publish_type` |
| `data_update` | `all`(bool)、`account_ids`(array) |

- `page_size`：1～100，默认 20；`page`：≥ 1，默认 1
- `publish_type`：enum `Video` / `Picture`
- `data_update` 标记为**写操作、非幂等**；`all=true` 与非空 `account_ids` 互斥；`source` 固定为 `cli`，不接受传入
- 工具 schema 设 `additionalProperties:false`，传未知参数会被拒绝

示例：

```json
{"name":"data_works","arguments":{"platform_id":3,"account_ids":["account-a"],"page":1,"page_size":20,"publish_type":"Video"}}
```

## 输出结构

### 外层包装

```json
{ "success": true, "command": "account list", "data": { ... } }
```

错误时（stderr，退出码 1）：

```json
{ "success": false, "command": "account list", "error": "API error (code 10401): URL不存在" }
```

### 分页 data 结构

```json
{
  "page": {
    "curPage": 1,
    "pageSize": 20,
    "totalSize": 91,
    "firstPage": true,
    "lastPage": false,
    "totalPage": 5
  },
  "data": [ ... ],
  "dataSize": 20
}
```

### 非分页 data 结构

| 命令 | `data` |
|------|--------|
| `team detail` | 单个对象（字段见 `platform-and-status.md` 与团队字段表） |
| `account groups` | 数组：`[{listUuid, listName, accountNum, onlineAccountNum}]` |
| `data update` | 对象：`{status, accountCount, message}` |

## 团队字段（`team detail`）

| 字段 | 类型 | 含义 |
|------|------|------|
| `parentUuid` | string | 团队 UUID |
| `teamName` | string | 团队名 |
| `teamIcon` | string | 团队图标 |
| `teamStatus` | int | 团队状态，见状态位表 |
| `vipLevel` | int | 会员等级，见状态位表 |
| `vipName` | string | 会员名称（推荐优先展示） |
| `vipStartTime` / `vipEndTime` | string | 会员起止时间 |
| `inviteApprovalMode` | int | 邀请审批模式 |
| `createTime` | string | 团队创建时间 |
| `teamUserNum` / `teamUserUseNum` | int | 团队人数上限 / 当前成员数 |
| `teamAccountNum` / `teamAccountUseNum` | int/string | 账号绑定上限 / 当前绑定数 |
| `totalCreationPoints` / `remainingCreationPoints` | int | 创作点数（总量 / 剩余） |
| `materialSpaceSize` / `materialSpaceUseSize` | long | 素材空间容量 / 已用（字节） |
| `teamNickName` | string | 当前用户在团队的昵称 |
| `teamRole` | int | 当前用户在团队的角色 |

## 账号分组字段（`account groups`）

| 字段 | 类型 | 含义 |
|------|------|------|
| `listUuid` | string | 列表 UUID（可传给 `data account` / `data works` 的 `--list-uuid`） |
| `listName` | string | 列表名称（可传给 `--list-name`） |
| `accountNum` | int | 该列表账号数 |
| `onlineAccountNum` | int | 该列表在线账号数 |
