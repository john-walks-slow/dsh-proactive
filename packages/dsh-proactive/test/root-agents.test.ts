import { test } from "node:test";
import assert from "node:assert/strict";
import type { Agent } from "@deepseek-ai/dsh-agent";
import { isRootAgent, listRootAgents, type RootAgentRegistry, type SubagentRootPort } from "../src/root-agents.js";

function agentOf(id: string, origin?: "subagent"): Agent {
  return { id, session: { id, header: { id, origin } } } as unknown as Agent;
}

const root = agentOf("root-1");
const otherRoot = agentOf("root-2");
const child = agentOf("child-1", "subagent");
const unknownOrigin = agentOf("unknown-origin");

test("isRootAgent: keeps AgentRegistry.roots() semantics when the runtime has it", () => {
  let listCalls = 0;
  const registry: RootAgentRegistry = {
    roots: () => [root, otherRoot],
    list: () => {
      listCalls += 1;
      return [root, otherRoot, child];
    }
  };
  assert.equal(isRootAgent(root, registry), true);
  assert.equal(isRootAgent(child, registry), false);
  assert.equal(listCalls, 0);
});

test("isRootAgent: uses subagents.rootOf() when roots() is gone (dsh 0.2.2)", () => {
  const subagents: SubagentRootPort = {
    rootOf: (agent) => {
      if (agent === root) return root;
      if (agent === child) return root;
      throw new Error("agent has no active runtime owner");
    }
  };
  const registry: RootAgentRegistry = { list: () => [root, child] };
  assert.equal(isRootAgent(root, registry, subagents), true);
  assert.equal(isRootAgent(child, registry, subagents), false);
  // rootOf throws for a caller with no active runtime owner: fall back to the
  // durable origin instead of silently skipping the agent.
  assert.equal(isRootAgent(otherRoot, registry, subagents), true);
  assert.equal(isRootAgent(agentOf("child-2", "subagent"), registry, subagents), false);
});

test("isRootAgent: an unowned caller falls back to the durable session origin", () => {
  const subagents: SubagentRootPort = {
    rootOf: () => {
      throw new Error("agent has no active runtime owner");
    }
  };
  const registry: RootAgentRegistry = { list: () => [root, child] };
  assert.equal(isRootAgent(root, registry, subagents), true);
  assert.equal(isRootAgent(child, registry, subagents), false);
});

test("isRootAgent: profiles without dsh-subagent classify by session.header.origin", () => {
  const registry: RootAgentRegistry = { list: () => [root, child, unknownOrigin] };
  assert.equal(isRootAgent(root, registry), true);
  assert.equal(isRootAgent(child, registry), false);
  assert.equal(isRootAgent(unknownOrigin, registry), true); // unknown origin != subagent -> root
});

test("listRootAgents: 0.2.1 registries expose roots() directly", () => {
  let listCalls = 0;
  const registry: RootAgentRegistry = {
    roots: () => [root, otherRoot],
    list: () => {
      listCalls += 1;
      return [root, otherRoot, child];
    }
  };
  assert.deepEqual(listRootAgents(registry).map((agent) => agent.id), ["root-1", "root-2"]);
  assert.equal(listCalls, 0);
});

test("listRootAgents: 0.2.2 registries filter list() through rootOf()", () => {
  const subagents: SubagentRootPort = {
    rootOf: (agent) => (agent === child ? root : agent)
  };
  const registry: RootAgentRegistry = { list: () => [root, child, otherRoot] };
  assert.deepEqual(listRootAgents(registry, subagents).map((agent) => agent.id), ["root-1", "root-2"]);
});

test("listRootAgents: degraded registries filter list() by origin", () => {
  const registry: RootAgentRegistry = { list: () => [root, child, unknownOrigin] };
  assert.deepEqual(listRootAgents(registry).map((agent) => agent.id), ["root-1", "unknown-origin"]);
});
