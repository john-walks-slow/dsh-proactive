# dsh-proactive DSH 0.2.2 兼容修复 验证要求

## 验证说明

- 验证对象：`dsh-proactive` 在 DSH 0.2.2（`AgentRegistry.roots()` 已移除）上的激活、工具注册与子 agent 隔离，兼顾 0.2.1 不回退。
- 环境/前置条件：Node.js >= 22.5；本机为 DSH Desktop 0.2.2-rc.5（自带 CLI：`D:/dsh/resources/runtime/cli/bin/dsh.cmd`），Node 24.21.0 / pnpm 11.28.5。仓库 devDependencies 仍是 0.2.1-rc.2 类型，只用于编译，不代表运行时。

## 验证项

| 验证步骤 | 预期结果 | 实际结果 | 状态 | 备注/证据 |
| -------- | -------- | -------- | ---- | --------- |
| 1. `tsc -p tsconfig.json` | 无类型错误 | 无输出，exit 0 | 通过 | 2026-11-29 本地 |
| 2. `node --test --test-isolation=none dist/test/*.test.js` | 全量用例通过，新增用例全绿 | 342 tests / 338 pass；4 个失败与基线一致（Windows 8.3 短路径、POSIX 路径字面量），新增 10 例全过 | 通过（除既有环境性失败） | 基线 worktree `e899dcc`：332 tests / 328 pass，失败集合相同 |
| 3. `tsc -p tsconfig.build.json` 产物冒烟 | `lib/index.js` 含兼容层调用 | `grep -c isRootAgent lib/index.js` = 2 | 通过 | `lib/index.js` 的 `registerOne` |
| 4. 0.2.2-rc.5 真实 `dsh web` profile 装包启动 | fiber 激活；`GET /api/dsh-proactive/state` 可取；`$DSH_HOME/proactive/` 创建 | 插件 0.3.2 tarball 装入独立 profile 并启动；`GET /api/dsh-proactive/state` → **200**（`server.dataDir` = `D:/dshfish/e2e-home/proactive`，`config.enabled` = true，返回 presets）；`proactive/alarms.json` 已创建；stderr 无 "did not activate" | 通过 | 修复前该版本在 `apply()` 即抛 `ctx.agents.roots is not a function`，路由与数据目录都不会存在 |
| 5. 真实 root agent 上的六个 `proactive_*` 工具 | root agent 可调用 `proactive_set/list/cancel/update/reclaim/update_settings` | `dsh headless` + 本地 mock OpenAI-compatible provider：root agent 调用 `proactive_list` 返回 `[]`（`tool_result.status = completed`） | 通过 | 会话 `session-814bc7e2-8949-4f41-b798-55e6f7b6ae44`；六工具由同一次 `registerProactiveTools` 注册，单测另断言六个名字 |
| 6. 0.2.2 上子 agent 不应拿到工具 | 子 agent 工具列表无 `proactive_*` | `subagent` 子会话 `ecc8907b-5306-41bd-818d-fcfa32f29122`（header `origin: "subagent"`、`delegationDepth: 1`、`parentSession: session-814bc7e2…`）调用 `proactive_list` → `Error: unknown tool "proactive_list"` | 通过 | 同一次 run 中父 agent 同一工具返回 `[]`，证明是过滤生效而非插件未加载 |
| 7. 0.2.1 profile 回归 | 行为与 0.3.2 一致（`roots()` 路径） | 未执行（本机只有 0.2.2-rc.5 运行时） | 部分验证 | `root-agents.test.ts` 覆盖 `roots()` 优先分支；建议发布前在 0.2.1 主机补测 |
| 8. `peerDependencies` 生效 | 0.2.2 安装不再被 peer 检查跳过 | 范围已改，需发布新版本后生效 | 待验证 | 包版本未 bump（PR 不代发布） |

## Canary 环境说明

- 用 DSH Desktop 0.2.2-rc.5 自带 CLI（`dsh.cmd` → `app.asar` 内的 `dsh-desktop-host`）启动独立 `DSH_HOME`（`D:/dshfish/e2e-home`），不触碰真实桌面 profile。
- 插件以 `npm pack` 产物（0.3.2 tarball）装进 profile 的 `dependencies`，并加入 `dsh.profile.bundles`（等价于官方 Plugins → Add plugin）。
- `dsh-headless` 基础 bundle 不含 `@deepseek-ai/dsh-workspace`，插件按设计 `inject` 了 `workspaceRegistry`，因此在纯 headless profile 上会保持 pending（不是本 PR 的缺陷）。canary 为 headless profile 插入 `@deepseek-ai/dsh-workspace@0.2.2-rc.5` 以模拟真实 host；web profile 自带该服务，无需额外处理。
- 模型侧用本地 mock OpenAI-compatible endpoint（`llm-pi-ai` 的 `providers.mock`）驱动工具调用，不发送真实模型请求；只验证 host 侧注册与过滤。

## 验证结论

真实 0.2.2 运行时已闭环：web profile 激活并落盘；root agent 六工具可用；子 agent 被正确排除。0.2.1 分支与包边界由单测覆盖，真实 0.2.1 回归仍建议发布前补测。

## 待跟进

- 发布新版本（建议 0.3.3）后 peer 范围才对 npm 安装生效。
- issue #10 评论者（YTST0912 / tzyaroma）可在 canary 上复测本实现。
- 0.2.1 真实 profile 回归（本机无该运行时）。
