/**
 * runtime-chat-adapter — 通用对话翻译器（"传话员"）。
 *
 * 职责只有两件，不含任何业务/ARC 知识：
 *   1) 入站：外部 agent 的一句话 -> 标准 AgentChatEvent
 *   2) 出站：用户的一句话 -> 标准 AgentChatCommand
 *
 * 契约与 transport 无关：WebSocket / CLI stdout / HTTP callback 都喂同一个 shape。
 */
export interface AgentChatEvent {
  kind: 'agent_message' | 'stage_progress' | 'gate_request';
  run_id: string;
  step_id: string;
  role: string;
  text: string;
  ts: number;
}

export interface AgentChatCommand {
  kind: 'user_message';
  run_id: string;
  step_id: string;
  text: string;
}

export type ChatSink = (event: AgentChatEvent) => void;

/** 把外部 agent 的原始消息翻成标准事件；过滤掉纯回显（ARC 现状会回 "Message received: ..."）。 */
export function normalizeAgentMessage(
  raw: { run_id: string; step_id: string; role: string; text: string },
  sink: ChatSink,
): boolean {
  const text = raw.text?.trim() ?? '';
  if (!text) return false;
  if (/^message received\s*[:：]/i.test(text)) return false; // 假回显，不推给前端
  sink({
    kind: 'agent_message',
    run_id: raw.run_id,
    step_id: raw.step_id,
    role: raw.role,
    text,
    ts: Date.now(),
  });
  return true;
}

/** 用户一句话 -> 送进当前阶段 agent 的标准命令。 */
export function toAgentCommand(runId: string, stepId: string, text: string): AgentChatCommand {
  return { kind: 'user_message', run_id: runId, step_id: stepId, text };
}
