# 账号趋势数据字段与平台差异（`data account`）

> 对应命令 `xdy-cli data account`，Open API `/open-api/accountTrendData/getAccountTrendDataV2`，MCP 工具 `data_account`。
> 返回 `Pager<AccountMetricVO>`。**核心：返回的指标集合是按平台裁剪后的结果**，同一个 `key` 在不同平台不一定出现。
>
> `trendFlag` 默认 `0`：仅返回 `metrics[].value` 等计算数据；传 `1` 才返回 `metrics[].trends` 曲线详情。CLI 对应 `--trend-flag 1`，MCP 对应 `trend_flag: 1`。

## 一、响应结构

CLI 外层固定为 `{"success":true,"command":"data account","data":<Pager>}`。`data` 为 Pager：

```json
{
  "page": { "curPage": 1, "pageSize": 20, "totalSize": 2, "firstPage": true, "lastPage": true, "totalPage": 1 },
  "data": [ /* AccountMetricVO */ ],
  "dataSize": 2
}
```

### AccountMetricVO（`data.data[]` 元素）

| 字段 | 类型 | 含义 |
|------|------|------|
| `accountId` | string | 账号业务 ID |
| `platform` | int | 平台 ID，见下方「支持的平台」 |
| `accountName` | string | 账号昵称（回填自 MySQL，可能为 `null`） |
| `accountAvatar` | string | 账号头像 URL |
| `loginStatus` | string | 登录状态：`Succesed` 在线 / `Never` 离线 |
| `start` / `end` | string | **本次请求的**日期窗口 `yyyy-MM-dd`，不是实际有数据的范围 |
| `trendUpdateTime` | string | 趋势数据最近刷新时间 `yyyy-MM-dd HH:mm:ss` |
| `workUpdateTime` | string | 作品数据最近刷新时间 `yyyy-MM-dd HH:mm:ss` |
| `metrics` | array | 指标数组，可能为空数组 |

### MetricVO（`metrics[]` 元素）

| 字段 | 类型 | 含义 |
|------|------|------|
| `key` | string | 指标 key（aliasName，**稳定标识，程序解析请用它匹配**） |
| `label` | string | 中文标签（仅展示用，各平台可能不同） |
| `kind` | string | 指标类型：`count` / `rate` / `duration` |
| `aggType` | string | 汇总方式：`SUM` / `AVG` / `LAST` |
| `value` | number | 区间汇总值 |
| `trends` | array | 仅 `trendFlag=1` 返回；曲线点按 `date` 升序 |

### TrendVO（`trends[]` 元素）

| 字段 | 类型 | 含义 |
|------|------|------|
| `date` | string | 日期 `yyyy-MM-dd` |
| `value` | number | 当日值 |

### value 的聚合规则

| aggType | 含义 |
|---------|------|
| `SUM` | 区间内所有有值的天相加 |
| `AVG` | 区间内有值的天求平均，保留 **4 位小数** |
| `LAST` | 取区间最后一天的值（快照类，如粉丝总数） |

## 二、指标为什么可能缺失

返回前有三道过滤，任一不满足即被丢弃：

1. **平台解析器**只产出该平台存在的别名；
2. 别名必须在白名单 `MetricLabelEnumV2` 中，未知别名直接跳过；
3. 该指标在请求窗口内**至少有一个曲线点**，窗口内无数据的指标被丢弃。

因此 `metrics` 可能是 `[]`，此时账号本身仍会出现在 `data.data[]` 中。

`label` / `kind` / `aggType` **恒定取自白名单**，与各平台解析器的内部命名无关。例如抖音内部叫「转发数」，输出 `label` 仍是「分享数」；小红书内部叫「发布笔记数」，输出是「发布作品数」。

## 三、支持的平台

`data account` 当前支持 **10 个平台**：

| platformId | 平台 | 简称 | 指标数 |
|-----------:|------|------|-------:|
| 1 | 微信公众号 | 公众号 | 8 |
| 2 | 小红书 | 小红书 | 21 |
| 3 | 抖音 | 抖音 | 15 |
| 5 | 头条号 | 头条 | 13 |
| 6 | 哔哩哔哩 | B站 | 13 |
| 7 | 快手 | 快手 | 7 |
| 8 | 微信视频号 | 视频号 | 10 |
| 10 | 百家号 | 百家号 | 16 |
| 12 | 知乎 | 知乎 | 14 |
| 43 | CSDN | CSDN | 11 |

其余 platformId 无解析器，通常返回空 Pager。

## 四、指标全集（按平台标注）

下表是白名单中会被各平台解析器产出的 key。「支持平台」列出会产出该 `key` 的平台；括号内是该平台的原生口径提示。

### 累加类（SUM / count）

| key | label | 支持平台 |
|-----|-------|---------|
| `playCount` | 播放量 | 抖音、小红书、视频号、公众号（阅读量）、快手、B站、头条（阅读/播放）、知乎（播放数）、百家号（播放/阅读数） |
| `diggCount` | 点赞数 | 抖音、小红书、视频号（点赞）、快手、B站（点赞）、头条、百家号 |
| `commentCount` | 评论数 | 全部 10 平台 |
| `shareCount` | 分享数 | 抖音、小红书、视频号、公众号、快手、B站（分享）、知乎、百家号（转发数） |
| `collectCount` | 收藏数 | 小红书、公众号、B站（收藏）、知乎、百家号、CSDN |
| `danmakuCount` | 弹幕数 | 小红书、B站（弹幕） |
| `quoteCount` | 引用数 | 小红书 |
| `exposureCount` | 曝光数 | 小红书、头条（展现量） |
| `riseFansCount` | 新增粉丝 | 抖音、小红书、视频号、公众号、B站（新增关注）、头条（涨粉数）、知乎（新增关注）、百家号（作品涨粉量）、CSDN |
| `cancelFansCount` | 取关粉丝 | 抖音、小红书、视频号、公众号、B站（取消关注）、头条（掉粉数）、知乎（取消关注）、百家号（取消粉丝）、CSDN |
| `netFansCount` | 净增粉丝 | 抖音、小红书、视频号、公众号、快手、B站、头条（粉丝变化数）、知乎（净增关注）、CSDN |
| `publishCount` | 发布作品数 | 抖音、小红书、公众号（群发篇数）、快手（作品量）、知乎（发布数） |
| `publishVideoNoteNum` | 发布视频 | 小红书 |
| `publishNormalNoteNum` | 发布图文 | 小红书 |
| `homepageViewCnt` | 主页访问量 | 抖音、小红书、知乎（主页访客）、百家号 |
| `likeCount` | 喜欢 | 视频号、知乎（喜欢数） |
| `followCount` | 关注 | 视频号 |
| `homeViewFansCount` | 回访粉丝量 | 抖音 |
| `visitorCount` | 空间访客 | B站 |
| `coinCount` | 硬币 | B站 |
| `incomeAmount` | 总收益 | B站（充电收益）、头条（昨日收益）、百家号（收益）、CSDN（总收益快照） |
| `fansImpressionCount` | 粉丝展现量 | 头条 |
| `fansPlayCount` | 粉丝阅读量 | 头条 |
| `readCount` | 阅读数 | 知乎、CSDN |
| `upvoteCount` | 赞同数 | 知乎 |
| `rePinCount` | 转发数 | 知乎 |
| `uninterestedCount` | 不感兴趣量 | 百家号 |
| `searchCount` | 百度搜索量 | 百家号 |
| `homepageUv` | 主页访问人数 | 百家号 |
| `homepageClickPv` | 主页点击量 | 百家号 |
| `homepageClickUv` | 主页点击人数 | 百家号 |
| `promotionCardClickCnt` | 推广名片点击 | CSDN |
| `articleOutlinkClickCnt` | 文内外链点击 | CSDN |

### 快照类（LAST / count）

| key | label | 支持平台 |
|-----|-------|---------|
| `totalFansCount` | 粉丝总数 | 抖音、小红书、视频号、公众号、B站、头条（总粉丝数）、CSDN |
| `activeFansCount` | 活跃粉丝数 | 头条 |
| `tieFansCount` | 铁粉数 | 头条 |
| `fanCount` | 粉丝数 | CSDN（与 `totalFansCount` 并存，同为快照） |

### 平均类（AVG / rate 或 duration）

| key | label | kind | 支持平台 |
|-----|-------|------|---------|
| `avgViewTime` | 平均播放时长 | duration | 抖音、小红书 |
| `viewTime` | 播放时长 | duration | 小红书 |
| `bounceRate2s` | 2秒跳出率 | rate | 抖音 |
| `completionRate5s` | 5秒完播率 | rate | 抖音 |
| `coverClickRatio` | 封面点击率 | rate | 抖音、小红书 |
| `videoFullViewRate` | 视频完播率 | rate | 小红书、快手（完播率） |
| `homeConversionRiseFansRate` | 主页转化涨粉率 | rate | 小红书、知乎（主页转粉率） |
| `clickRate` | 点击率 | rate | 百家号 |
| `interactRate` | 互动率 | rate | 百家号 |

> 「会产出」≠「一定会出现」：账号在该窗口内无对应曲线点时，该指标仍会被剔除。

## 五、各平台差异详解

### 抖音（platform 3）— 15 项

数据来源：`dashboardMetrics[].english_metric_name`（内含每日 `trends`）+ `fansMetrics`。

- 独有指标：`bounceRate2s`、`completionRate5s`、`homeViewFansCount`（回访粉丝量）
- 粉丝指标拆分来源：
  - `netFansCount` / `cancelFansCount` / `totalFansCount` 来自 `dashboardMetrics`
  - `riseFansCount`（`fansMetrics.new_fans_cnt`）与 `homeViewFansCount`（`fansMetrics.home_view_fans_cnt`）由解析器单独补充
- 不产出 `collectCount`：抖音趋势侧无收藏指标（收藏只在作品侧，见 `works-fields.md`）
- 只取合计 `value`，子渠道拆分（douyin/xigua/yumme）不进归一化

### 小红书（platform 2）— 21 项

数据来源：`accountBase.thirty.*_list`（元素为毫秒时间戳 + `count`）+ `fansOverallNew.thirty`。

- 指标较全，独有：`collectCount`、`danmakuCount`、`quoteCount`、`exposureCount`、`viewTime`、`publishVideoNoteNum`、`publishNormalNoteNum`、`videoFullViewRate`、`homeConversionRiseFansRate`
- 粉丝三件套来自 `fansOverallNew.thirty` 的 `rise_fans_list`（新增）/ `leave_fans_list`（取关）/ `fans_list`（总数）
- 只取 `thirty` 窗口（`seven` 是其子集）

### 视频号（platform 8）— 10 项

数据来源：`video.totalData` 与 `article.totalData` 按天相加还原账号总量 + `fansTrend`。

- 独有：`likeCount`（喜欢）、`followCount`（关注）
- **语义易混**：视频号 `diggCount` 是「点赞」（来自 `fav`），`likeCount` 才是「喜欢」；`diggCount` 在各平台都对应「点赞数」
- 粉丝四件套来自 `fansTrend` 的 `add`（新增）/ `reduce`（取关）/ `netAdd`（净增）/ `total`（总数）
- 无发布量指标、无时长/比率类指标
- 每日值数组不含日期，按最外层 `startTs`（秒级时间戳）+ 数组下标逐天推算

### 微信公众号（platform 1）— 8 项

数据来源：`articleStat.all_article_stat_tendency.list`（仅取 `scene==9999` 全场景合计行）+ `userAnalysis.category_list[0].list`。

- `playCount` 实为**阅读量**（`read_uv`，阅读人数口径）；`publishCount` 为**群发篇数**（`mass_pv`）
- 粉丝四件套：`new_user` / `cancel_user` / `netgain_user` / `cumulate_user`
- 内容行 `date` 为秒级时间戳，粉丝行已是 `yyyy-MM-dd`
- 跳过 `appmsgReport`（1/7/30 天预聚合）与 `all_article_stat_source`（无日期聚合），二者非每日序列

### 快手（platform 7）— 7 项

数据来源：顶层 `ninety` / `thirty` / `seven` 三窗口（优先 `ninety`），各含 `basicData[]`。

- 基础七项：播放量、点赞量、评论量、分享量、净增粉丝、发布作品数（`WORKS`）、完播率
- `videoFullViewRate`（完播率）每日值可为**小数**，AVG 汇总后保留 4 位小数
- `trendData` 元素为 `{date:"yyyyMMdd", count}`，日期归一化为 `yyyy-MM-dd`

### 哔哩哔哩（platform 6）— 13 项

数据来源：`overview.ninety.graph`（9 项每日序列）+ `fans.ninety`（粉丝）+ `elec.ninety.graph`（充电收益）。

- 独有：`visitorCount`（空间访客）、`coinCount`（硬币）、`incomeAmount`（充电收益）
- `netFansCount` 来自 `overview` 的 `fan`（= follow − unfollow 净增）
- **单点指标**：`riseFansCount` / `cancelFansCount` 是窗口聚合单值（`follow` / `unfollow`），只落一个曲线点，SUM 汇总即该单值
- `totalFansCount` 为 `fans.graph.all_fans` 每日累计序列，LAST 取窗口末日

### 头条号（platform 5）— 13 项

数据来源：`contentStat.graph[]` + `fans.graph[]` + `income.graph[]`（各约 30 天逐日）。

- `playCount` = `go_detail_count + play_count`（图文进入 + 视频播放**两口径合并**）；图文账号 `play_count` 为 -1 会被过滤
- `fansPlayCount` 同理 = `fans_go_detail_count + fans_play_count`
- 独有：`exposureCount`（展现量）、`fansImpressionCount`（粉丝展现量）、`fansPlayCount`（粉丝阅读量）、`activeFansCount`（活跃粉丝数，LAST）、`tieFansCount`（铁粉数，LAST）
- **`tieFansCount` 是无日期总量**，仅记录接收当天单点，历史趋势不可用
- `incomeAmount` 为每日收益（元）

### 知乎（platform 12）— 14 项

数据来源：`memberAggr.thirty.graph[]`（内容）+ `follow.graph[]`（关注），日期字段 `p_date`。

- `readCount`（阅读数，`pv`）与 `playCount`（播放数，`play`）**并存**，图文看阅读、视频看播放
- **赞同 vs 喜欢**：`upvoteCount`（赞同数，`upvote`，可能为 -1 被过滤）与 `likeCount`（喜欢数，`like`）是两个指标，切勿合并
- 独有：`upvoteCount`、`rePinCount`（转发数）
- 粉丝三件套来自 `follow.graph[]`；`homepageViewCnt`（主页访客）与 `homeConversionRiseFansRate`（主页转粉率）同源

### 百家号（platform 10）— 16 项

数据来源：`appStatistic.thirty.graph[]` + `homepage.graph[]` + `income.graph[]`，指标最多。

- 独有：`uninterestedCount`（不感兴趣量）、`searchCount`（百度搜索量，`disp_pv`）、`homepageUv` / `homepageClickPv` / `homepageClickUv`（主页访问/点击三件套）、`clickRate`（点击率）、`interactRate`（互动率）
- `shareCount` 的原生口径是「转发数」（`share_count`）
- 原始值多为字符串（BigDecimal 兼容）；homepage 段的 `"--"` 会被安全过滤
- `incomeAmount` 为每日收益（`total_income`，日期为秒级时间戳）

### CSDN（platform 43）— 11 项

数据来源：`blog.thirty.graph[]` + `fans.graph[]`，日期字段均为 `pdate`。

- 独有：`promotionCardClickCnt`（推广名片点击）、`articleOutlinkClickCnt`（文内外链点击）
- `fanCount`（粉丝数，`fanCount`）与 `totalFansCount`（粉丝总数，`totalFans`）**并存**，均为 LAST 快照
- **`incomeAmount` 是累计现金总收益的单点快照**（锚定 `income.graph` 最后一天），SUM 汇总即该值；切勿当作每日收益逐日累加解读

## 六、跨平台注意事项

- **用 `key` 匹配，不要假设固定集合**：十平台指标集不同（7～21 项），同一账号也可能因窗口内无数据而缺项。
- **同一 `key` 语义可能不同**：`diggCount` 抖音/小红书/快手=点赞数、视频号=点赞；`likeCount` 在视频号是「喜欢」、在知乎也是「喜欢」，但知乎另有 `upvoteCount`（赞同）；`playCount` 在公众号是阅读量（UV 口径）、在知乎是播放数。
- **收益类口径不一**：B站/头条/百家号是每日收益可累加，CSDN 是累计总收益快照；头条 `incomeAmount` 标签为「总收益」但实为逐日值求和。
- **快照类指标仅反映窗口末日**：`totalFansCount` / `activeFansCount` / `tieFansCount` / `fanCount` 取区间最后一天，不是区间增量。
- **AVG 类不可累加**：比率/时长类 `value` 是区间均值，跨天或跨账号求和没有意义。
- **时效性看两个更新时间**：`loginStatus=Never` 时数据可能长期不刷新，用 `trendUpdateTime` / `workUpdateTime` 判断新鲜度。
- **非支持平台**：服务端不校验平台白名单，但无对应解析器的 platformId 通常返回空 Pager。
