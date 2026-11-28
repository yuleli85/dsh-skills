# 作品数据字段与平台差异（`data works`）

> 对应命令 `xdy-cli data works`，Open API `/open-api/accountData/getAccountWorksV2`，MCP 工具 `data_works`。
> 返回 `Pager<WorkVO 投影>`。**核心：各平台字段来源不同，`extra` 内容差异最大**。
>
> 支持 **10 个平台**：抖音(3)、小红书(2)、视频号(8)、公众号(1)、快手(7)、哔哩哔哩(6)、头条号(5)、知乎(12)、百家号(10)、CSDN(43)。

## 一、响应结构

CLI 外层固定为 `{"success":true,"command":"data works","data":<Pager>}`。`data` 为 Pager：

```json
{
  "page": { "curPage": 1, "pageSize": 20, "totalSize": 91, "firstPage": true, "lastPage": false, "totalPage": 5 },
  "data": [ /* 作品对象 */ ],
  "dataSize": 20
}
```

## 二、作品对象字段（顶层）

| 字段 | 类型 | 含义 |
|------|------|------|
| `workId` | string | 作品 ID（各平台原生 ID） |
| `authorId` | string | 平台级账号唯一标识（PG 存储用，跨团队共享） |
| `accountId` | string | 团队级账号 ID |
| `platform` | int | 平台 ID，见文首支持列表 |
| `accountName` | string | 账号昵称 |
| `accountAvatar` | string | 账号头像 |
| `title` | string | 作品标题（各平台来源见下文） |
| `cover` | string | 封面地址 |
| `describe` | string | 作品文案/描述 |
| `shareLink` | string | 作品链接（由客户端上报，可能为 `null`） |
| `publishTime` | number | 发布时间，**毫秒时间戳**（如 `1754724960000`） |
| `playCount` | number | 播放/阅读量 |
| `likeCount` | number | 点赞量 |
| `commentCount` | number | 评论量 |
| `favCount` | number | 收藏量 |
| `shareCount` | number | 分享量 |
| `publishType` | string | `Video` / `Picture` |
| `workType` | int | 可见性：0 公开 / 1 私密 / 2 好友可见 / 10 未知。**仅视频号有值**，其余平台恒为 `null` |
| `dataUpdateTime` | string | 作品数据最近刷新时间 `yyyy-MM-dd HH:mm:ss` |
| `extra` | object | 平台差异字段（白名单 + 仅数值），见下文 |

> `workType` 由视频号原生 `visibleType` 归一而来；原始 `permissionCode` **不在对外输出中**。新平台（公众号/快手/B站/头条/知乎/百家号/CSDN）解析器均不设置可见性，`workType` 恒为 `null`。

## 三、各平台字段来源差异

### 抖音（3） / 小红书（2） / 视频号（8）

| 输出字段 | 抖音（3） | 小红书（2） | 视频号（8） |
|----------|-----------|-------------|-------------|
| `title` | `description` | `title` | `desc.finderNewlifeDesc.richTextTitle` 优先，否则 `desc.description` |
| `describe` | `description`（与 title 同源） | `title`（与 title 同源） | `desc.description` |
| `cover` | `cover.url_list[0]`，无则 `cover.uri` | `cover_url` | `desc.media[0].thumbUrl`，无则 `url` |
| `playCount` ← | `metrics.view_count` | `read_count` | `readCount` |
| `likeCount` ← | `metrics.like_count` | `like_count` | `likeCount`（原生「推荐」） |
| `commentCount` ← | `metrics.comment_count` | `comment_count` | `commentCount` |
| `favCount` ← | `metrics.favorite_count` | `fav_count` | `favCount`（原生「喜欢」） |
| `shareCount` ← | `metrics.share_count` | `share_count` | `forwardAggregationCount` |
| `publishTime` | `create_time` **秒 → 毫秒** | `post_time` **已是毫秒** | `createTime` **秒 → 毫秒** |
| `workType` | 无 → `null` | 无 → `null` | `visibleType`：`1`→0、`3`→1、其它→10 |
| `publishType` / `shareLink` | 客户端上报对象字段 | 客户端上报对象字段 | 客户端上报对象字段 |

补充说明：

- 抖音：无独立标题字段，文案即标题即描述；计数与比率原始值多为字符串，长文条目可能为空串（会归一为 `null`）。
- 小红书：笔记 `title` 即文案，`title` 与 `describe` 同源；日期字段本身已是毫秒。
- 视频号：`video` 块返回全部作品，`article` 块可能重复返回图文那条，服务端按 `objectId` 去重；「推荐」映射到 `likeCount`、「喜欢」映射到 `favCount`，与抖音/小红书的点赞/收藏列对齐。

### 微信公众号（1）

| 输出字段 | 来源 / 说明 |
|----------|------------|
| `workId` | `msgid` |
| `title` / `describe` | `title` / `digest`（摘要） |
| `publishTime` | `send_time` **秒 → 毫秒** |
| `shareLink` | `shareLink`，缺失回退 `content_url` |
| `playCount` | `read_num`（**阅读量**，阅读人数口径） |
| `likeCount` | `old_like_num`（点赞） |
| `shareCount` | `share_num` |
| `commentCount` | `comment_num` |
| `favCount` | 平台无此数据 → `null` |

- **语义陷阱**：`like_num` 是「喜欢/在看」、`old_like_num` 才是「点赞」，二者切勿混淆（在看数走 `extra.zaikanCount`）。

### 快手（7）

| 输出字段 | 来源 / 说明 |
|----------|------------|
| `workId` | `photoId` |
| `publishTime` | 原生毫秒，不转换 |
| `playCount` / `likeCount` / `commentCount` | 顶层同名 |
| `favCount` | `collectCount`（收藏） |
| `shareCount` | 平台无分享数据 → `null` |
| `describe` | 无独立描述字段 → `null` |

### 哔哩哔哩（6）

| 输出字段 | 来源 / 说明 |
|----------|------------|
| `workId` | `workId`（bvid） |
| `title` / `cover` | 顶层优先，缺失回退 `Archive` 嵌套 |
| `publishTime` | 原生毫秒，不转换 |
| `playCount` / `likeCount` / `commentCount` / `favCount` / `shareCount` | 顶层同名，五项齐全 |

### 头条号（5）

| 输出字段 | 来源 / 说明 |
|----------|------------|
| `workId` | `workId`（gid） |
| `publishTime` | 原生毫秒，不转换 |
| `playCount` / `likeCount` / `commentCount` | 顶层同名 |
| `favCount` / `shareCount` | 平台无收藏/分享数据 → `null` |
| `describe` | 无 → `null` |

### 知乎（12）

| 输出字段 | 来源 / 说明 |
|----------|------------|
| `workId` | `workId` |
| `publishTime` | 原生毫秒，不转换 |
| `playCount` | 阅读数（`reaction.read_count` / `view_count`） |
| `likeCount` | **赞同数**（`likeCount`） |
| `commentCount` / `favCount` | 顶层同名（fav=收藏） |
| `shareCount` | `forwardCount`（**转发数**） |
| `describe` | 无 → `null` |

- **赞同 vs 喜欢**：`likeCount` 是赞同数；喜欢数（`heartCount`）走 `extra.heartCount`，两者切勿合并。

### 百家号（10）

| 输出字段 | 来源 / 说明 |
|----------|------------|
| `workId` | `workId`（article_id） |
| `publishTime` | 原生毫秒，不转换 |
| `playCount` | 播放/阅读量 |
| `likeCount` / `commentCount` / `favCount` / `shareCount` | 顶层同名，四项齐全 |
| `describe` | 顶层 `describe` |

### CSDN（43）

| 输出字段 | 来源 / 说明 |
|----------|------------|
| `workId` | `workId`（articleId） |
| `publishTime` | 原生毫秒，不转换 |
| `playCount` | 阅读量 |
| `likeCount` | 点赞量 |
| `commentCount` / `favCount` | 顶层同名（fav=收藏量） |
| `shareCount` | 平台无分享数据 → `null` |
| `extra` | 不收集差异指标，通常为 `{}` |

## 四、`extra` 收集规则（重要）

`extra` 只保留**白名单内**且**可解析为数值**的字段：

1. 键必须在 Open API `WORK_EXTRA_FIELDS` 白名单中；
2. 值必须能转 `BigDecimal`（数字、数字字符串、空串→视为可空；非数字字符串、对象、数组被丢弃）；
3. **已提升为独立列的键不会重复进 `extra`**（如抖音 `view_count` / `like_count`、快手 `playCount`、B站 `shareCount` 等）；
4. 嵌套对象会**递归展平**后再按上述规则筛选（如抖音 `metrics.*`；B站/知乎/头条为控制噪声只挑差异标量，**不做全量展平**）；
5. 因此不同平台 `extra` 的 key 集合完全不同，没有可保底出现的字段，甚至可能是 `{}`。

## 五、各平台 `extra` 差异字段

> 下表为各平台**可能出现**的 `extra` key（取决于原始上报是否含该字段且为数值）。

### 抖音（platform 3）

| key | 含义 |
|-----|------|
| `subscribe_count` | 新增粉丝量 |
| `unsubscribe_count` | 取关量 |
| `completion_rate` | 完播率 |
| `completion_rate_5s` | 5秒完播率 |
| `bounce_rate_2s` | 2秒跳出率（导出列中也叫「划走率」） |
| `avg_view_second` | 平均播放时长 |
| `avg_view_proportion` | 平均播放比例 |
| `description_spread_rate` | 文案展开率 |
| `description_completion_rate` | 文案读完率 |
| `image_avg_view_count` | 平均浏览图片数 |
| `cover_click_rate` | 封面点击率 |
| `count` | 图片总数 |

### 小红书（platform 2）

| key | 含义 |
|-----|------|
| `imp_count` | 曝光 |
| `coverClickRate` | 封面点击率（注意是驼峰，与抖音的 `cover_click_rate` 不同） |
| `increase_fans_count` | 涨粉 |
| `view_time_avg` | 人均观看时长 |
| `danmaku_count` | 弹幕 |

### 视频号（platform 8）

| key | 含义 |
|-----|------|
| `followCount` | 关注 |
| `forwardCount` | 分享（`forwardAggregationCount` 缺失时的兜底口径） |
| `ringsetCount` | 设为铃声 |
| `statusrefCount` | 设为状态 |
| `snscoverCount` | 设为朋友圈封面 |
| `wecomLinkClickCount` | 企微链接点击次数 |
| `wecomLinkClickUv` | 企微链接点击人数 |
| `wecomContactAddCount` | 添加到通讯录次数 |
| `wecomContactAddUv` | 添加到通讯录人数 |

> 白名单里还包含 `readCount` / `likeCount` / `favCount` / `commentCount` / `forwardAggregationCount`，但视频号这五项已提升为顶层列并从 `extra` 剔除，实际不会出现在 `extra` 中。

### 微信公众号（platform 1）

| key | 含义 |
|-----|------|
| `zaikanCount` | 喜欢/在看数（原生 `like_num` / `zaikanCount`） |

### 快手（platform 7）

| key | 含义 |
|-----|------|
| `followCount` | 关注量 |
| `fpr` | 完播率 |
| `duration` | 视频时长（秒） |

> 播放/点赞/评论/收藏已提升为顶层列；`playUrl`、`video` 等非数值字段不会进 `extra`。

### 哔哩哔哩（platform 6）

| key | 含义 |
|-----|------|
| `danmaku` | 弹幕数 |
| `coin` | 硬币数 |
| `duration` | 视频时长（秒，来自 `Archive.duration`） |

> 分区名（`typename` / `parent_tname`）、标签（`tag`）、`bvid` / `aid` 为字符串，会被数值过滤排除在 `extra` 之外。

### 头条号（platform 5）

| key | 含义 |
|-----|------|
| `impressionCount` | 展现量 |

### 知乎（platform 12）

| key | 含义 |
|-----|------|
| `upvoteCount` | 赞同数（`reaction.vote_up_count`，想法/想法赞同的兜底口径） |
| `heartCount` | 喜欢数（与 `likeCount` 赞同数是两回事） |

### 百家号（platform 10）

| key | 含义 |
|-----|------|
| `incomeAmount` | 收益（0 也会保留，缺失不补） |

### CSDN（platform 43）

无差异指标，`extra` 通常为 `{}`。

## 六、使用注意

- **`extra` 是按平台各异的稀疏集合**：先判断存在再取值，不要假设某个 key 一定有值。
- **计数单位是「个/次」，比率与时长也是数值**：`fpr` / `completion_rate` 等是百分比数值，`duration` / `avg_view_second` 是秒。
- **`publishTime` 是毫秒数值**，需要可读时间请自行格式化；跨平台单位已统一（公众号/抖音/视频号已做秒→毫秒转换，其余平台原生毫秒）。
- **`workType` 常为 `null`**：需要可见性口径时仅视频号可用，且 `null` 表示平台未提供。
- **顶层计数各平台并非全有**：快手/CSDN 无 `shareCount`，头条无 `favCount` / `shareCount`，公众号无 `favCount`——统计前先判空。
- **知乎 `likeCount` 是赞同数**，喜欢数在 `extra.heartCount`；公众号 `likeCount` 是点赞，在看数在 `extra.zaikanCount`。
- **`cover` 可能是带过期签名的 URL**：抖音 `cover.uri`（TOS 资源 key）不在对外输出中，长期引用请及时转存。
- **作品按发布时间过滤**：`--start-time` / `--end-time` 过滤的是 `publishTime`，不是 `dataUpdateTime`。
