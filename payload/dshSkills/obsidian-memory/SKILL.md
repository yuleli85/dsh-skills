---
name: obsidian-memory
description: Obsidian 共享记忆中枢的全局规则入口。所有任务开始前先读中枢记忆，任务结束后把新增规则/偏好/决策写回中枢。各 AI 平台原生记忆仅作辅助缓存，冲突时以 Obsidian 最新有效版本为准。
whenToUse: 任何任务开始前（必读）与任务结束时（写回）；需要跨项目、跨平台回忆历史事实、用户偏好或技术决策时；发现记忆内容冲突需要裁决时。
---

# Obsidian 共享记忆中枢（最高优先级全局规则，2026-11-11 起）

`C:\Users\56389\Documents\Obsidian Vault\AI-Memory\` 是所有 AI 项目和设备共享的**唯一永久记忆中枢**。

## 任务前必读（先读再干活）

1. `AI-Memory\00-Global-Rules.md`（全局规则）
2. `AI-Memory\01-User-Preferences.md`（用户偏好）
3. `AI-Memory\02-Projects\` 中当前项目档案（`_index.md` 为总目录）
4. `AI-Memory\03-Decisions.md` 中相关历史决策

## 任务后必写

- 将本次任务新增的重要规则、用户偏好、工作流事实、技术决策提炼写回上述对应文件。
- 在 `AI-Memory\CHANGELOG.md` 顶部表格追加一行（时间 + 变更摘要）。

## 冲突判定

- DSH 自身的会话记录 / 项目上下文 / 各类缓存保留使用，但仅作**辅助缓存**。
- 与 Obsidian 内容冲突时，**以 Obsidian 最新有效版本为准**（按条目日期 + CHANGELOG 判定，详见 `AI-Memory\README.md`）。
- 过期信息标注 `[已过期 YYYY-MM-DD]` 而非直接删除，由每日复盘（凌晨 1 点）统一清理。

## 纪律

- 敏感信息（密钥等）不写入 Obsidian。
- 记忆条目必须带日期标记；不确定的信息标注 `[待确认]`。
