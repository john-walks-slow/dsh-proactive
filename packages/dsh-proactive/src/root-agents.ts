/**
 * Root-agent resolution across dsh runtime generations.
 *
 * dsh 0.2.1 and earlier exposed `AgentRegistry.roots()` (agents whose runtime
 * owner is empty) and `isOwnedBy()`. dsh 0.2.2 moved agent ownership into the
 * subagent subsystem and removed both members, so a plugin that called
 * `ctx.agents.roots()` failed activation with
 * `TypeError: ctx.agents.roots is not a function`.
 *
 * The replacement ladder, authoritative source first:
 *
 *   1. `registry.roots()`          — exact 0.2.0/0.2.1 semantics (runtime owner).
 *   2. `subagents.rootOf(agent)`  — exact 0.2.2 semantics: an ordinary live
 *      root resolves to itself, a managed subagent resolves to its tree root.
 *      dsh-subagent throws `SubagentError` when the caller has no active
 *      runtime owner (delegated but inactivated, or a stale activation), so the
 *      call is guarded and falls through to the durable header flag.
 *   3. `session.header.origin`     — durable classification present in BOTH
 *      generations. Only used when the profile does not compose dsh-subagent.
 *      The failure direction is deliberate: an unknown origin counts as a root,
 *      because over-registering the proactive tools is harmless while missing
 *      them is exactly the bug this shim fixes.
 *
 * Known, accepted divergence: a session created as a subagent child
 * (`origin: "subagent"`) that is later resumed as a top-level agent is a runtime
 * root under 0.2.1 `roots()` but not under this ladder. Scheduling host-level
 * wakes from a delegated session is not desirable, so the 0.2.2 answer wins.
 */
import type { Agent } from "@deepseek-ai/dsh-agent";

/** The slice of AgentRegistry this plugin needs; roots exists through 0.2.1 only. */
export interface RootAgentRegistry {
  readonly roots?: () => Agent[];
  readonly list: () => Agent[];
}

/** The slice of the subagent runtime this plugin needs (0.2.2+). */
export interface SubagentRootPort {
  readonly rootOf?: (agent: Agent) => Agent;
}

function isSubagentSession(agent: Agent): boolean {
  return agent.session.header.origin === "subagent";
}

/** True when the agent is a top-level agent (not a managed subagent). */
export function isRootAgent(agent: Agent, registry: RootAgentRegistry, subagents?: SubagentRootPort): boolean {
  if (typeof registry.roots === "function") return registry.roots().includes(agent);
  if (subagents !== undefined && typeof subagents.rootOf === "function") {
    try {
      return subagents.rootOf(agent) === agent;
    } catch {
      return !isSubagentSession(agent);
    }
  }
  return !isSubagentSession(agent);
}

/** Every live top-level agent; same ordering as the runtime registry reports. */
export function listRootAgents(registry: RootAgentRegistry, subagents?: SubagentRootPort): Agent[] {
  if (typeof registry.roots === "function") return registry.roots();
  return registry.list().filter((agent) => isRootAgent(agent, registry, subagents));
}
