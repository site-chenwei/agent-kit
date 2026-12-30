# 归档治理、取代吸收与 CI 接入

> 仅在以下场景读取：方案被取代/合并、批量清理过期笔记、把校验接进团队 CI。日常写/改/查无需加载。

## 1. 部分重叠 vs 完全吸收

- **部分重叠**：新方案只覆盖旧方案一部分 → 两篇都留，双方加相对 Markdown 链接，只更新仍成立的事实。禁止归档。
- **完全吸收**：旧方案被彻底淘汰时，同批完成四步：
  1. 审计旧篇资产：独有的安全边界、否定性保证、失败场景、重引入条件、验证缺口。
  2. 搬迁到新篇的 `## Decision` / `## Alternatives considered` / `## Consequences`。
  3. 处理旧篇：
     - **物理删除**：新篇已吸收全部独特内容且入站链接已改完 → 直接删文件，不进 `archived/`。
     - **归档冻结**：旧篇仍有独立约束杠杆 → 用 `notes.mjs archive` 移入 `archived/`；互链写在新笔记里。
  4. 修复入站链接：把 CLI 报告的活跃笔记入站相对链接改到新篇（引历史快照时才指向 `archived/`）。

## 2. 活跃区免检保留红线与清理标准

判断依据是「未来防撞护栏价值」，**不看字数或存续时间**。

### 免检保留（即使年代久远也留在 `implemented/`）
- **所有权边界**：明确界定模块调用权限与职责划分（如“UI 层严禁直连 DB”）。
- **否定性保证**：明确承诺“绝不提供某项能力”或“永不兼容某旧协议”。
- **安全与合规底线**：防注入、鉴权绕过或数据泄露的刚性约束。
- **易复踩的被否方案**：极具诱惑力但已验证会引发故障/死锁的替代路线。

### 归档 / 清理规则
- **可归档（仅限 `implemented/`）**：被新架构取代但仍留有独立杠杆的记录；已完成使命的一次性设计与窄适配细节。
- **`proposed/` 绝不归档**：前提消失或不再推进 → 改为 `Status: rejected — <原因>` 并移入 `rejected/`，或已被其他方案吸收时直接删除。
- **无防重犯价值的 `rejected/` 直接删**：所依赖的旧技术/API 已彻底移除、未来模型绝无可能再提该路线时，物理删除。

## 3. 校准示例

- **应归档的 `implemented/`**：
  - 折叠侧边栏控制栏（已闭环的次要 UI 行为）；
  - 已废弃 CLI 参数的单点适配器（细节多但对未来设计无杠杆）；
  - 已完成使命的一次性文档迁移管线（现行生成器本身即权威）。
- **应保留的 `implemented/`**：
  - 事件溯源会话存储（基础持久化边界）；
  - 跨模块所有权解析规则（所有权立法）；
  - 并行 pre-push 门禁（仍指导门禁排程）；
  - 已下线但写明了重引入条件的特性边界（保留直到重新启用）。
- **`rejected/` 存与删**：
  - 保留「合并独立构建产物」（合并诱惑仍在，防重犯价值还在）；
  - 删除依赖已下线协议/接口的被否提案（前提已消失，不会再被重提）。

## 4. 永久冻结契约与 CLI 行为

`notes.mjs archive <note> [--superseded-by <new-note>]` 在零破坏性 pre-flight 校验通过后执行：

1. 在第 4 行紧邻 `Status: implemented` 插入 `Archived: YYYY-MM-DD`（L1 `# Agent Note: ...` / L2 空行 / L3 `Status: implemented` / L4 `Archived: YYYY-MM-DD` / L5 空行），并归一化为 LF。
2. 移入 `archived/<class>/<filename>`，严禁再编辑、重排版或删除。
3. 将 SHA-256 写入 `archived/manifest.json`（若已有 manifest 损坏或结构非法，直接报错退出，绝不清空重写）。
4. 扫描活跃笔记中仍指向原路径的相对 Markdown 链接（忽略代码块、注释和行内代码）。
5. 传入 `--superseded-by` 时校验目标为另一篇活跃笔记，并在**新笔记**末尾幂等追加指向归档快照的相对链接（不修改归档篇）。

校验规则（`notes.mjs verify` / `verify-archived`）：
- 逐行校验归档头部、`archived/{class}/yyyy-mm-dd-topic.md` 层级与 `manifest.json` 哈希。
- 有 Git 仓库时（即使整目录 `.agents/notes/` 被删除，仍会向上查找仓库根），对照基线 ref 强制 **append-only**（已封印条目被删或被改即失败）。基线 ref 由 `AGENT_NOTE_ARCHIVE_BASE_REF` 指定，默认 `HEAD`；显式指定但 ref 不存在时报错失败（避免浅克隆静默绕过）。
- 无 Git 仓库或无提交时降级为磁盘哈希自校验并打印 warning。
- 历史归档缺少封印时，跑一次 `notes.mjs verify --write` 补写 `manifest.json`。

## 5. 团队 CI 接入

将安装目录里的 `templates/verify-notes.yml` 复制到宿主仓库 `.github/workflows/verify-notes.yml`：
- 确认脚本路径与项目级 Skill 安装路径一致，并将 Skill 文件一并提交。
- 保留 `fetch-depth: 0` 与 `AGENT_NOTE_ARCHIVE_BASE_REF: ${{ github.event.pull_request.base.sha || github.event.before }}`，确保 PR 和 push 都能验证归档封印 append-only。
- 在 `AGENTS.md` / `CONTRIBUTING.md` 写明非平凡改动须同步更新或新增 Note，且 CI 必过 `verify`。
