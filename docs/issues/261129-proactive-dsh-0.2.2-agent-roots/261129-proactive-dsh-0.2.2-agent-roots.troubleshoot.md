# 排查诊断：DSH 0.2.2 移除 AgentRegistry.roots() 导致 dsh-proactive 激活失败

- 问题编号：`261129-proactive-dsh-0.2.2-agent-roots`
- 日期：2026-11-29
- 上游 issue：<https://github.com/john-walks-slow/dsh-proactive/issues/10>
- 状态：已确诊（置信度 100%，运行时源码与复现环境版本均已核对）

---

## 1. 现象描述

- 环境：DSH 0.2.2-rc.3 / issue 评论补充 0.2.2-rc.5（npm `latest`），`dsh-proactive@0.3.2`，Windows 11 x64，Node 24.21.0。
- 插件装上了，bundle 行 `enabled: true`，但 `fiberPhase: failed`，diagnostic 即：
  `TypeError: ctx.agents.roots is not a function or its return value is not iterable`
- 后果：`proactive_set` / `proactive_list` / `proactive_cancel` / `proactive_reclaim` 一个都不注册；Web 面板能渲染但没有任何数据源；`$DSH_HOME/proactive/` 目录从不创建（旧告警只是「消失」，不是进入休眠）。
- 用户侧只能回退到 DSH 0.2.1。

## 2. 根因分析

### 2.1 平台侧：`roots()` 与 `isOwnedBy()` 被删除

- 0.2.1-rc.2 的 `@deepseek-ai/dsh-agent`（`lib/index.js:623-625`）：

  ```js
  roots() { return [...this.store.values()].filter((entry) => entry.owner === void 0).map((entry) => entry.agent); }
  list()  { return [...this.store.values()].map((entry) => entry.agent); }
  ```

- 0.2.2-rc.5 的 `@deepseek-ai/dsh-agent` `src/index.ts` 中 `roots(` 出现 **0 次**，`isOwnedBy(` 也一并消失；只剩 `get(id)`（:580）与 `list()`（:588-590）：

  ```ts
  list(): Agent[] { return [...this.store.values()].map(entry => entry.agent); }
  ```

### 2.2 插件侧：两处调用点，而且第一处是过滤器

`packages/dsh-proactive/src/index.ts`（0.3.2）：

```ts
const registerOne = (agent: Agent) => {
  if (registered.has(agent)) return;
  if (!ctx.agents.roots().includes(agent)) return;   // ← 不是 null check
  ...
};
const stopCreated = ctx.on("agent/created", ({ agent }) => { registerOne(agent); return undefined; });
for (const existing of ctx.agents.roots()) { registerOne(existing); }   // ← 启动扫描
```

第一处表达的是「只在 root agent 上注册、绝不在 subagent 上注册」，不是防御式空值检查。因此只修第二处（启动扫描）不够：`agent/created` 触发 `registerOne` 时还会以同样错误抛异常。

### 2.3 为什么不能直接 `roots()` → `list()`

`list()` 没有过滤，直接替换会把 `proactive_*` 工具注册到子 agent 上。子 agent 的工具集会随 delegation 携带到子会话，等于让子 agent 也能替用户改闹钟，破坏既有「工具作用域 = root agent 代用户行事」的边界。

### 2.4 为什么 `origin === 'subagent'` 也不完全等价

- `roots()` 判据是**运行时 owner**（谁创建了这个 live agent）。
- `session.header.origin` 判据是**durable 会话分类**，0.2.2 的 `dsh-session` 校验它只能是 `'subagent'` 或缺失；`parentSession` 的存在不构成 subagent 分类（见其类型注释）。
- 差异场景：
  - 非 subagent 运行时托管的子 agent（origin 缺失）→ origin 过滤会**多注册**；
  - subagent-origin 的会话被 resume 成顶层 → `roots()` 会包含它，origin 过滤会**漏注册**。
- 因此修复采用能力优先级：`roots()` > `subagents.rootOf()` > origin 降级，只在 0.2.2 上走 `rootOf`。

### 2.5 `subagents.rootOf()` 的坑

`@deepseek-ai/dsh-subagent@0.2.2-rc.5` 的 `src/manager.ts:503-522`：

- 普通 live root → 返回自身；
- 受管子 agent → 返回树根（≠ 自身）；
- **delegated 但没有 activation、或 caller 不是精确的 live 实例 → 抛 `SubagentError('agent has no active runtime owner', 'UNAUTHORIZED')`**。

所以必须 `try/catch`；抛错时按 origin 降级判定，而不是当成 root 或直接放弃。另外 0.2.1 的 `dsh-subagent` **没有** `rootOf`（出现 0 次），运行时能力探测必须同时覆盖「服务不存在」与「方法不存在」。

## 3. 修复方案

见同目录 `*.summary.md` 的「修复实施」。要点：`src/root-agents.ts` 纯函数兼容层 + `index.ts` 两处接线 + peer 范围扩展 + 10 个新单测。

## 4. 复现与核对清单（供后续回归）

1. `npm pack` 装包到 0.2.2-rc.5 profile，启动 DSH，看 bundle 行 `fiberPhase` 是否 `active`。
2. 工具列表应出现 `proactive_set/list/cancel/update/reclaim`。
3. `$DSH_HOME/proactive/` 应在首次 set 或面板打开后出现 `alarms.json`。
4. 用 `subagent` 起一个子 agent，确认它**没有**拿到 `proactive_*` 工具。
5. 在 0.2.1 profile 上重复 1-3，确认旧路径未回退。
