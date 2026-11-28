import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { Context } from "@deepseek-ai/cordis";
import { apply } from "../src/index.js";

// host-less smoke test for the real apply(): a fake cordis context stands in for
// the runtime so the regression from issue #10 (ctx.agents.roots is not a
// function) fails here instead of in a desktop fiber.
const TOOL_NAMES = [
  "proactive_set",
  "proactive_list",
  "proactive_cancel",
  "proactive_update",
  "proactive_reclaim",
  "proactive_update_settings"
];

interface FakeAgent {
  agent: Agent;
  registered: string[];
}

function createAgent(id: string, origin?: "subagent"): FakeAgent {
  const registered: string[] = [];
  const agent = {
    id,
    session: { id, header: { id, origin } },
    ctx: {
      effect: (fn: () => unknown) => {
        const disposer = fn();
        return typeof disposer === "function" ? disposer : () => undefined;
      },
      get: () => undefined,
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
      tools: {
        register: (definition: { name: string }) => {
          registered.push(definition.name);
          return () => undefined;
        }
      }
    }
  } as unknown as Agent;
  return { agent, registered };
}

interface FakeHost {
  ctx: Context;
  emitCreated: (agent: Agent) => void;
}

function createHost(options: { agents: Agent[]; roots?: () => Agent[]; rootOf?: (agent: Agent) => Agent }): FakeHost {
  const createdListeners: ((payload: { agent: Agent }) => unknown)[] = [];
  const ctx = {
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    get: (name: string) =>
      name === "subagents" && options.rootOf !== undefined ? { rootOf: options.rootOf } : undefined,
    on: (event: string, listener: (payload: { agent: Agent }) => unknown) => {
      if (event === "agent/created") createdListeners.push(listener);
      return () => undefined;
    },
    agents: {
      roots: options.roots,
      list: () => [...options.agents]
    }
  } as unknown as Context;
  return {
    ctx,
    emitCreated: (agent: Agent) => {
      for (const listener of createdListeners) listener({ agent });
    }
  };
}

async function withHost(
  options: { agents: Agent[]; roots?: () => Agent[]; rootOf?: (agent: Agent) => Agent },
  run: (host: FakeHost) => void
): Promise<void> {
  const dataDir = mkdtempSync(join(tmpdir(), "dsh-proactive-activation-"));
  const previous = process.env["DSH_PROACTIVE_DATA_DIR"];
  process.env["DSH_PROACTIVE_DATA_DIR"] = dataDir;
  const host = createHost(options);
  const dispose = await apply(host.ctx);
  try {
    run(host);
  } finally {
    await dispose();
    if (previous === undefined) delete process.env["DSH_PROACTIVE_DATA_DIR"];
    else process.env["DSH_PROACTIVE_DATA_DIR"] = previous;
    rmSync(dataDir, { recursive: true, force: true });
  }
}

function assertToolsRegistered(fake: FakeAgent): void {
  assert.deepEqual([...fake.registered].sort(), [...TOOL_NAMES].sort());
}

test("apply: dsh 0.2.2 registry (no roots()) registers proactive tools on roots only", async () => {
  const root = createAgent("root-live");
  const child = createAgent("child-live", "subagent");
  const lateRoot = createAgent("root-late");
  const lateChild = createAgent("child-late", "subagent");
  const rootOf = (agent: Agent): Agent => {
    if (agent === child.agent || agent === lateChild.agent) return root.agent;
    if (agent === root.agent || agent === lateRoot.agent) return agent;
    throw new Error("agent has no active runtime owner");
  };
  await withHost({ agents: [root.agent, child.agent], rootOf }, (host) => {
    assertToolsRegistered(root);
    assert.deepEqual(child.registered, []);
    host.emitCreated(lateRoot.agent);
    assertToolsRegistered(lateRoot);
    host.emitCreated(lateRoot.agent);
    assert.equal(lateRoot.registered.length, TOOL_NAMES.length);
    host.emitCreated(lateChild.agent);
    assert.deepEqual(lateChild.registered, []);
  });
});

test("apply: dsh 0.2.2 profile without dsh-subagent falls back to session origin", async () => {
  const root = createAgent("root-live");
  const child = createAgent("child-live", "subagent");
  const lateRoot = createAgent("root-late");
  await withHost({ agents: [root.agent, child.agent] }, (host) => {
    assertToolsRegistered(root);
    assert.deepEqual(child.registered, []);
    host.emitCreated(lateRoot.agent);
    assertToolsRegistered(lateRoot);
    host.emitCreated(lateRoot.agent);
    assert.equal(lateRoot.registered.length, TOOL_NAMES.length);
  });
});

test("apply: dsh 0.2.1 registry keeps using roots()", async () => {
  const root = createAgent("root-live");
  const child = createAgent("child-live", "subagent");
  const lateRoot = createAgent("root-late");
  const roots: Agent[] = [root.agent];
  await withHost({ agents: [root.agent, child.agent], roots: () => [...roots] }, (host) => {
    assertToolsRegistered(root);
    assert.deepEqual(child.registered, []);
    roots.push(lateRoot.agent);
    host.emitCreated(lateRoot.agent);
    assertToolsRegistered(lateRoot);
    host.emitCreated(child.agent);
    assert.deepEqual(child.registered, []);
  });
});
