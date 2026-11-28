# 平台 ID 与状态位

## 一、平台 ID 映射

来源：账号中心平台枚举全量口径。后端 `GetAccountInfoListReq` 仅对其中一个子集（`-3,1..20,102`）做参数校验，其余平台仍会出现在账号中心的返回里。

### 基础平台（1–56）

| platformId | 平台 | platformId | 平台 |
|-----------:|------|-----------:|------|
|          1 | 微信公众号 |         29 | 财富号 |
|          2 | 小红书 |         30 | 住小帮 |
|          3 | 抖音 |         31 | 喜马拉雅 |
|          4 | 企鹅号 |         32 | 百度贴吧 |
|          5 | 头条号 |         33 | 支付宝 |
|          6 | 哔哩哔哩 |         34 | 微淘号 |
|          7 | 快手 |         35 | 淘宝逛逛 |
|          8 | 微信视频号 |         36 | 拼多多 |
|          9 | 微博 |         37 | 支付宝商家号 |
|         10 | 百家号 |         38 | 什么值得买 |
|         11 | 西瓜视频 |         39 | 苏宁号 |
|         12 | 知乎 |         40 | DOU+ |
|         13 | AcFun |         41 | 懂车号 |
|         14 | 腾讯微视 |         42 | 车家号 |
|         15 | 爱奇艺号 |         43 | CSDN |
|         16 | 搜狐号 |         44 | 闲鱼 |
|         17 | 搜狐视频 |         45 | 美团 |
|         18 | 简书号 |         46 | 小世界 |
|         19 | 易车号 |         47 | 美篇 |
|         20 | 网易号 |         48 | 咪咕视频 |
|         21 | 大鱼号 |         49 | 得物 |
|         22 | 一点号 |         50 | Z视频 |
|         23 | 雪球号 |         51 | 搜狗问问 |
|         24 | 皮皮虾 |         52 | 斗鱼 |
|         25 | 豆瓣号 |         53 | 悟空问答 |
|         26 | 京东号 |         54 | 携程内容中心 |
|         27 | 美拍号 |         55 | 腾讯视频 |
|         28 | 美柚号 |         56 | TapTap |

### 商业化与投放平台（101–107）

| platformId | 平台 | platformId | 平台 |
|-----------:|------|-----------:|------|
|        101 | 巨量星图 |        105 | 巨量抖店 |
|        102 | 巨量百应-达人 |        106 | 腾讯互选 |
|        103 | 小红书专业号 |        107 | 微任务 |
|        104 | 小红书蒲公英 | | |

### AI 平台（150–155）

| platformId | 平台 | platformId | 平台 |
|-----------:|------|-----------:|------|
|        150 | 豆包 |        153 | DeepSeek |
|        151 | 元宝 |        154 | Kimi |
|        152 | 千问 |        155 | miniMax |

### 其它

| platformId | 平台 |
|-----------:|------|
|        201 | Tik Tok |
|        202 | 自定义 |

说明：

- **以响应里的 `platformName` 为准**。平台名可能随时新增，别用固定的 platformId 反推名字。
- `-3` 是负数，仅表示抖音创作者中心，只用于筛选语义，数据接口不接受。

### 数据中心支持的平台

`data account` / `data works` 支持 **10 个平台**：

| platformId | 平台 | 趋势解析器 | 作品解析器 |
|-----------:|------|-----------|-----------|
| 1 | 微信公众号 | `gzhTrendDataV2` | `gzhWorksDataV2` |
| 2 | 小红书 | `xhsTrendDataV2` | `xhsWorksDataV2` |
| 3 | 抖音 | `dyTrendDataV2` | `dyWorksDataV2` |
| 5 | 头条号 | `toutiaoTrendDataV2` | `toutiaoWorksDataV2` |
| 6 | 哔哩哔哩 | `bilibiliTrendDataV2` | `bilibiliWorksDataV2` |
| 7 | 快手 | `ksTrendDataV2` | `ksWorksDataV2` |
| 8 | 微信视频号 | `sphTrendDataV2` | `sphWorksDataV2` |
| 10 | 百家号 | `baijiahaoTrendDataV2` | `baijiahaoWorksDataV2` |
| 12 | 知乎 | `zhihuTrendDataV2` | `zhihuWorksDataV2` |
| 43 | CSDN | `csdnTrendDataV2` | `csdnWorksDataV2` |

其余平台（微博、企鹅号、西瓜视频等）暂无解析器，查询不会返回有效指标。各平台指标/字段差异见 `account-trend-fields.md` 与 `works-fields.md`。

### 常用别名（展示用）

`account list` 的 `platformId` 一次可多选；`data account` / `data works` 必须单值。查询作品时最常用：

```bash
xdy-cli data works --platform-id 2    # 小红书
xdy-cli data works --platform-id 3    # 抖音
xdy-cli data works --platform-id 8    # 微信视频号
xdy-cli data works --platform-id 7    # 快手
xdy-cli data works --platform-id 6    # 哔哩哔哩
xdy-cli data works --platform-id 1    # 微信公众号
xdy-cli data works --platform-id 5    # 头条号
xdy-cli data works --platform-id 12   # 知乎
xdy-cli data works --platform-id 10   # 百家号
xdy-cli data works --platform-id 43   # CSDN
```

## 二、状态位枚举

### loginStatus（登录状态）

出现在：`account list`、`data account`。

| 值 | 含义 |
|----|----|
| `Succesed` | 在线 （**注意拼写：单 s，不是 Successed**） |
| `Never` | 离线 |

> 账号不在线时，作品与趋势数据可能不刷新；`data update` 也需要对应客户端在线。

### type（账号绑定类型）

出现在：`account list`。

| 值 | 含义 |
|----|------|
| 1 | 扫码绑定 |
| 2 | 口令绑定 |
| 3 | 企业授权 |

### isTop（是否置顶）

出现在：`account list`。

| 值 | 含义 |
|----|------|
| 1 | 置顶 |
| 0 | 未置顶 |

### teamStatus（团队状态）

出现在：`team detail`。

| 值 | 含义 |
|----|------|
| 1 | 正常 |
| -1 | 已解散 |

> 只有正常团队能通过鉴权，通常不会返回 -1。

### teamRole（当前用户角色）

出现在：`team detail`。决定可查看范围与可执行操作。

| 值 | 含义 |
|----|------|
| 1 | 创建者 |
| 2 | 管理员 |
| 3 | 普通成员 |

### vipLevel（会员等级）

出现在：`team detail`。`vipName` 是对应名称，建议优先展示 `vipName`。

| 值 | 含义 |
|----|------|
| 0 | 免费版 |
| 1 | 运营版 |
| 2 | 专业版 |
| 3 | 团队初级版 |
| 4 | 团队创作版 |
| 5 | 团队旗舰版 |

> **是否有效付费**不看 `vipLevel > 0` 就下结论：需同时满足会员已开始且未过期（`vipStartTime`/`vipEndTime`）。它直接决定能查多少天的数据。

### inviteApprovalMode（邀请审批模式）

出现在：`team detail`。

| 值 | 含义 |
|----|------|
| 0 | 需要审批 |
| 1 | 免审批 |

### publishType（发文类型）

出现在：`data works`（请求与响应）。

| 值 | 含义 |
|----|------|
| `Video` | 视频 |
| `Picture` | 图文 |

> 请求筛选只接受 `Video` / `Picture` 两个值；内部模型还定义了 `MiniVideo`（竖版短视频）、`Article`、`MicroArticle` 等，但作品接口不对外使用。

### workType（作品可见性）

出现在：`data works`。**是归一化后的编码，各平台原生编码不同**。

| 归一化值 | 含义 |
|---------:|------|
| 0 | 公开 |
| 1 | 私密 |
| 2 | 好友可见 |
| 10 | 未知状态 |

各平台原生编码映射：

| 平台 | 原生编码 | 归一化 | 说明 |
|------|---------|-------:|------|
| 抖音 | 0 / 1 / 2 | 0 / 1 / 2 | 公开 / 私密 / 好友可见 |
| 小红书 | 0 / 1 / 4 | 0 / 1 / 2 | 公开 / 私密 / 互关好友可见 |
| 视频号 | 1 / 3 | 0 / 1 | 1=可见→公开，3=私密 |

> **抖音与小红书当前不返回可见性**：`workType` 为 `null`；只有视频号会按 `visibleType` 填值。跨平台统计时不要假设 `workType` 一定有值。

### accountDataIsOpen（数据中心状态）

**注意：该字段未在当前六项 Open API 中暴露**（仅内部账号数据模型 `OpenApiAccountDataResp` 使用）。如后续版本开放，语义如下：

| 值 | 含义 |
|----|------|
| 1 | 正常数据 |
| -1 | 暂未开通数据中心 |
| -2 | 尚未生成数据 |

## 三、状态位出现位置速查

| 字段 | team detail | account list | data account | data works | data update |
|------|:-----------:|:-----------:|:-----------:|:----------:|:-----------:|
| `loginStatus` | | ✅ | ✅ | | |
| `type` | | ✅ | | | |
| `isTop` | | ✅ | | | |
| `teamStatus` | ✅ | | | | |
| `teamRole` | ✅ | | | | |
| `vipLevel` / `vipName` | ✅ | | | | |
| `inviteApprovalMode` | ✅ | | | | |
| `publishType` | | | | ✅ | |
| `workType` | | | | ✅（仅视频号有值） | |
| `status`（下发结果） | | | | | ✅ |

## 四、平台分类（展示分组用，非接口字段）

后端用于聚合展示的平台分类（按平台**名称**归类）。完整平台清单以上方「平台 ID 映射」为准，本节只覆盖用于分组展示的子集：

- **热门平台**：抖音、小红书、快手、微信视频号、哔哩哔哩、微信公众号、百家号、企鹅号、头条号、微博、知乎、搜狐号
- **内容平台**：简书号、易车号、网易号、大鱼号、一点号、雪球号、豆瓣号、美柚号、财富号、住小帮、喜马拉雅、百度贴吧、淘宝逛逛、微淘号、支付宝、什么值得买、懂车号、车家号、CSDN、美篇、搜狗问问、悟空问答、携程内容中心、Tik Tok
- **电商平台**：京东号、拼多多、美团、得物、支付宝商家号、小红书专业号、DOU+、闲鱼、巨量抖店、巨量百应-达人、巨量星图、小红书蒲公英、腾讯互选
- **视频平台**：西瓜视频、AcFun、腾讯微视、爱奇艺号、搜狐视频、皮皮虾、咪咕视频、Z视频、腾讯视频、斗鱼
- **AI 平台**：豆包、元宝、千问、DeepSeek、Kimi、miniMax
