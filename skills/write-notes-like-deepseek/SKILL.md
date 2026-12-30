---
name: write-notes-like-deepseek
description: Use when a change is non-trivial — behavior, architecture, cross-file contracts, tooling/process, testing strategy, or on-disk/wire/config formats — or when retrieving, verifying, superseding, or archiving engineering decisions in .agents/notes/, or auditing simplifications. Skips mechanical edits (CRUD, styling, formatting, patches, tagging). 中文：非平凡改动、检索/校验/归档决策、推翻旧决定或简化审计时用；机械小改跳过。
---

# Write Notes Like DeepSeek

> 宿主 `AGENTS.md` / `CLAUDE.md` 与用户直接指令高于本 Skill。本 Skill 服务模型工作流：查得准、守得住、验得过。

## 1. 判别红线

- **不写**：排版/错别字/无歧义重命名、样式微调、不改行为的依赖补丁或打标、常规 CRUD、单模块看 diff 即懂的修复。
- **必须写**：改行为、架构、跨文件契约、工具链/流程、测试策略、落盘/网络/配置格式，或代码和单测推导不出“动机 / 不变量 / 放弃了什么”的决定；拿不准从严。
- **归属**：决定未变仅事实（路径/符号/默认值）变 → **原地更新**（禁追加流水账）；决定或理由翻转 → **新建并互链**（禁把旧 `## Decision` 改反）。
- **目录**：默认 `.agents/notes/`；自定义根沿用本结构时设 `AGENT_NOTE_ROOT`；宿主已有不兼容格式（如编号 MADR `docs/adr/0001-*.md`）时遵循宿主，不套用本脚本。

## 2. 目录与骨架（脚本强校验）

`{proposed|implemented|rejected|archived}/{class}/yyyy-mm-dd-topic.md`（按需建目录；禁 `INDEX.md`；日期为首次提出日）。

`class` 封闭集：`feature` 可见能力/行为 · `bug-fix` 缺陷/复盘 · `simplification` 只删不增（含行为不变重构）· `architecture` 结构/边界/依赖 · `process` 工具链/门禁/流程 · `testing` 测试基建/策略。

头块与 H2 固定英文（半角冒号、L2/L4 空行、必需节非空）；正文随宿主语言（默认简体中文）：

```markdown
# Agent Note: <标题>

Status: <proposed | implemented | rejected — 一句话原因>
```

- `proposed`：`## Problem` → `## Proposal` → [自由节] → `## Alternatives considered` → `## Acceptance criteria` → `## Risks`
- `implemented`：`## Problem` → `## Decision`（现在时）→ [自由节] → `## Alternatives considered` → `## Consequences`（可选 `## Verification`；禁 `## Proposal` / `## Plan` / `## Migration plan` / `## Acceptance criteria`）
- `rejected`：冻结 `proposed`（必需 `## Problem`、`## Proposal`、`## Alternatives considered`），结论在 `Status:`；无防重犯价值直接删文件。

`## Alternatives considered` 只写真权衡过的对手方案（先最强理由再否）；确无竞争方案写「无」，不要编。`## Consequences` 必写收益、代价、已知上限与重访触发条件。

## 3. 工作流

1. **先查再动**：跑 `notes.mjs list` 与 `search <模块/路径/符号>`（默认排除 `archived/`）；能查到的事实不问用户。
2. **有取舍才问**：需求明确直接做；仅开放决策需一轮编号列出并附推荐，确认后再动手。
3. **写前审计**：对命中的活跃笔记当场分类（无关 / 部分重叠互链 / 完全取代删或归档 / 过时提案转 `rejected` 或删），同批落盘。
4. **同批转正**：`proposed` → 移入 `implemented/<class>/`（日期不动）、改 `Status: implemented`、`## Proposal` 改现在时 `## Decision`、`## Acceptance criteria` / `## Risks` 折入 `## Consequences`（或 `## Verification`）、删计划段，随代码同批提交。
5. **写入纪律 + 必验**：
   - 写清真实路径、符号、配置键/环境变量与 `MUST` / `NEVER`；跨 Note 用相对链接；无基线不写相对量词。
   - 只写 HEAD 可验证事实；去会话/PR 叙事（删 `本 PR` / `不再` / `改为`），用现在时或反事实。
   - 静默自检并修缺口，**不打印固定自检报告**（仅报无法自决的缺口）。
   - 写/改 Note 后必跑 `notes.mjs verify`（退出码 `0` 才完成）。

## 4. CLI（零依赖，Node >=18）

在宿主根目录运行（`<SKILL_DIR>` 为当前加载的 `SKILL.md` 目录，勿 `cd` 进去，勿假定 `.agents/skills/...`）：

```sh
node "<SKILL_DIR>/scripts/notes.mjs" list [--all] [--lifecycle <name>] [--class <name>] [--json]
node "<SKILL_DIR>/scripts/notes.mjs" search <词1> [词2...] [--include-archived] [--json]
node "<SKILL_DIR>/scripts/notes.mjs" verify [--write]
node "<SKILL_DIR>/scripts/notes.mjs" archive <note> [--superseded-by <新笔记>]
```

有 `npm run verify-notes` 时直接用；自定义根设 `AGENT_NOTE_ROOT`。

## 5. 按需参考（未命中不读）

- `references/governance.md` — 取代吸收、归档红线与示例、团队 CI 接入。
- `references/simplification.md` — 简化审计信号与证实方法。
