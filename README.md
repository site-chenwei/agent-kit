# agent-kit

个人收集的 Skills、DSH Plugins、Claude Plugins 合集。

## 目录结构

| 目录 | 说明 |
| --- | --- |
| `skills/` | 通用 Agent Skills（`SKILL.md` 格式） |
| `dsh-plugins/` | DeepSeek Harness（DSH）插件 |
| `claude-plugins/` | Claude Code 插件 |

## 新增约定

- 每个 Skill 独立一个目录，放在 `skills/<name>/`，内含 `SKILL.md`。
- 每个插件独立一个目录，放在对应插件目录下，保留自身 `package.json` / 插件清单。
- 提交前确认不包含密钥、令牌或内部敏感信息。
