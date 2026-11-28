# dsh-proactive DSH 0.2.2 兼容修复 验证要求

## 验证说明

- 验证对象：`dsh-proactive` 在 DSH 0.2.2（`AgentRegistry.roots()` 已移除）上的激活与工具注册，兼顾 0.2.1 不回退。
- 环境/前置条件：Node.js >= 22.5；本机验证用仓库 devDependencies（0.2.1-rc.2 类型）编译，真实 0.2.2 运行时验证需可用的 dsh CLI。

## 验证项

| 验证步骤 | 预期结果 | 实际结果 | 状态 | 备注/证据 |
| -------- | -------- | -------- | ---- | --------- |
| 1. `tsc -p tsconfig.json` | 无类型错误 | 无输出，exit 0 | 通过 | 2026-11-29 本地 |
| 2. `node --test --test-isolation=none dist/test/*.test.js` | 全量用例通过，新增用例全绿 | 342 tests / 338 pass；4 个失败与基线一致（Windows 8.3 短路径、POSIX 路径字面量），新增 10 例全过 | 通过（除既有环境性失败） | 基线 worktree `e899dcc`：332 tests / 328 pass，失败集合相同 |
| 3. `tsc -p tsconfig.build.json` 产物冒烟 | `lib/index.js` 含兼容层调用 | `grep -c isRootAgent lib/index.js` = 2 | 通过 | `lib/index.js` 的 `registerOne` |
| 4. 0.2.2-rc.5 真实 profile 装包启动 | `fiberPhase: active`，六个工具注册，`$DSH_HOME/proactive/` 创建 | 未执行 | 待验证 | 本机无 dsh CLI / dsh-e2e，只有 node+pnpm |
| 5. 0.2.2 上子 agent 不应拿到工具 | 子 agent 工具列表无 `proactive_*` | 未执行 | 待验证 | 依赖第 4 项环境 |
| 6. 0.2.1 profile 回归 | 行为与 0.3.2 一致（roots 路径） | 未执行 | 待验证 | 单测已覆盖 roots 优先分支 |
| 7. `peerDependencies` 生效 | 0.2.2 安装不再被 peer 检查跳过 | 范围已改，需发布后生效 | 待验证 | 包版本未 bump（PR 不代发布） |

## 验证结论

静态与单测层面已闭环：类型检查通过、新增 10 例全绿、基线对照确认无回归。真实 DSH 0.2.2 profile 的激活、子 agent 隔离与 0.2.1 回归待有 dsh CLI 的环境执行。

## 待跟进

- issue #10 评论者（YTST0912 / tzyaroma）已验证过最小补丁思路，可在 canary 上复测本实现。
- 发布新版本（建议 0.3.3）后 peer 范围才对 npm 安装生效。
