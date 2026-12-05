/**
 * Task — 通用工作单元（对齐 multica 的 task board）。
 * 纯领域模型：不 import express / sqlite / fs / crypto，不知道任何业务仓库。
 */
export type TaskStatus = 'pending' | 'ready' | 'running' | 'blocked' | 'done' | 'failed';

export interface Task {
  id: string;
  run_id: string;
  step_id: string;
  role: string;
  title: string;
  status: TaskStatus;
  tools: string[];
  depends_on: string[];
  gate: 'approve' | null;
}

export interface WorkflowDefinition {
  id: string;
  steps: Array<{ id: string; title: string; role: string; tools: string[]; gate: string | null }>;
  edges: Array<{ from: string; to: string; kind?: string; max_retries?: number }>;
}

/** workflow 定义 + runId -> 8 个 Task，全部共享同一个 run_id。 */
export function tasksFromWorkflow(wf: WorkflowDefinition, runId: string): Task[] {
  return wf.steps.map((s) => ({
    id: `${runId}:${s.id}`,
    run_id: runId,
    step_id: s.id,
    role: s.role,
    title: s.title,
    status: wf.edges.some((e) => e.to === s.id) ? 'pending' : 'ready',
    tools: s.tools,
    depends_on: wf.edges.filter((e) => e.to === s.id && e.kind !== 'conditional').map((e) => e.from),
    gate: s.gate === 'approve' ? 'approve' : null,
  }));
}
