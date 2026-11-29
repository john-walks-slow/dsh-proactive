# 261129-dsh-proactive 适配 DSH 0.2.2（`AgentRegistry.roots()` 移除）

## 背景

DSH 0.2.2 把 root agent 判定从 `AgentRegistry` 移入 subagent 子系统（commit `b3d4933f39` 从 `@deepseek-ai/dsh-agent` 删除 `roots()`，同时删除 `isOwnedBy()`）。`dsh-proactive` 0.3.2 在装配阶段调用 `ctx.agents.roots()`，于是 fiber 激活直接抛：

```
TypeError: ctx.agents.roots is not a function or its return value is not iterable
```

后果是整条插件链路不生效：`proactive_set/list/cancel/reclaim` 全部不注册、`$DSH_HOME/proactive/` 从不创建、Web 面板能渲染但拿不到任何数据源（issue #10，作者 MEASAEA；评论 YTST0912 在 0.2.2-rc.5 复现）。

## 根本原因

1. **API 删除**：0.2.2 的 `AgentRegistry` 只剩 `get(id)` 与 `list()`；`list()` 返回**全部** live agent，没有 root 过滤。
2. **两处调用点**：`src/index.ts` 里 `registerOne` 的守卫与 `apply()` 末尾的启动扫描。前者不是 null check，而是「只在 root agent 注册、绝不在子 agent 注册」的过滤器——只补后者，`agent/created` 触发 `registerOne` 时仍会以同样错误炸掉。
3. **语义不等价**：0.2.1 的 `roots()` 判据是**运行时 owner 为空**；`session.header.origin === 'subagent'` 是 **durable 会话分类**。两者在「由非 subagent 运行时托管的子 agent」与「subagent-origin 会话被 resume 成顶层」两类场景上结论不同，所以不能简单把 `roots()` 改名成 `list().filter(origin)`。
4. **测试无法兜底**：devDependencies 钉在 0.2.1-rc.2，其 `.d.ts` 仍声明 `roots()`，`tsc` 完全通过——正是包内 AGENTS.md 的既有铁律「平台 API 契约以线上运行时为准，devDependency 的 .d.ts 会说谎」。

## 修复实施

1. **新增 `src/root-agents.ts`**：把 root 判定抽成纯函数，按运行时可用的能力逐级降级：
   - 有 `agents.roots()`（0.2.1 及更早）→ 沿用原语义；
   - 无 `roots()` 但有 `ctx.subagents.rootOf(agent)`（0.2.2）→ `rootOf(agent) === agent`，`rootOf` 抛 `SubagentError` 视为非 root；
   - 两者都不可用 → `String(agent.session?.header?.origin ?? "") !== "subagent"` 降级（origin 缺失按 root 处理，失败方向是「多注册」而不是「静默不注册」）。
2. **`src/index.ts` 接线**：`agentRegistry` 走能力探测、`subagents` 用 `ctx.get("subagents", false)` 可选读取；`registerOne` 守卫与启动扫描都改调 `isRootAgent` / `listRootAgents`；保留 `WeakSet` 的 O(1) 去重。**不新增 `inject`**——没有 dsh-subagent 的 profile 不能因此整插件不激活。
3. **`package.json`**：五个 peer（dsh-agent / dsh-llm / dsh-session / dsh-session-persistence / dsh-tools）范围扩为 `^0.2.0-rc.1 || ^0.2.1-rc.2 || ^0.2.2-rc.3`，让 0.2.2 安装不再被 peer 检查静默跳过。
4. **测试**：`test/root-agents.test.ts`（7 例，覆盖 roots 优先、rootOf 的 root/child、rootOf 抛错回退、无 subagents 的 origin 降级、listRootAgents 三形态）与 `test/activation.test.ts`（3 例，覆盖 0.2.1/0.2.2/降级三种装配形态，断言六个工具注册与 `agent/created` 去重）。

## 验证

- `tsc -p tsconfig.json` 通过；`node --test --test-isolation=none dist/test/*.test.js`：342 个用例 338 通过。
- 失败的 4 个用例在改动前的基线 worktree 上同样失败（`panel` / `canonicalize` / 两个 `proactive_set`，均与本改动无关的 Windows 8.3 短路径与 POSIX 路径字面量问题）；新增 10 个用例全过。
- 真实 0.2.2 profile 的激活验证尚未执行：本机 DSH runtime 只有 node/pnpm，没有可跑的 dsh CLI 与 `dsh-e2e`。

## 待跟进

- 在真实 DSH 0.2.2 profile 上复测（issue 评论者已表示愿意测试 canary build）。
- 发布新版本后 peer 范围才对外生效；在此之前从源码安装才带修复。
