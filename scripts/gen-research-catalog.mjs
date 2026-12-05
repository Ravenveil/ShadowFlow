/**
 * 从 8 个 rp-*.agent.yaml 生成「内置科研论文团」Catalog 蓝图。
 * 前端「论文专家团 · 一键即用」fork 这个蓝图 → 自动建群 + 8 角色 + DAG。
 * 真源是 agent yaml + team yaml；本脚本只做投影，可重复运行。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const AGENTS = join(ROOT, '.shadowflow/agents');

const order = [
  ['rp-coordinator', 'coordinator'],
  ['rp-literature', 'literature'],
  ['rp-analyst', 'analyst'],
  ['rp-designer', 'designer'],
  ['rp-runner', 'runner'],
  ['rp-decision', 'decision'],
  ['rp-writer', 'writer'],
  ['rp-reviewer', 'reviewer'],
];

// 极简 yaml 读（本脚本产出格式固定，避免引额外依赖）
function parseAgent(file) {
  const text = readFileSync(file, 'utf-8');
  const out = {};
  let key = null;
  for (const line of text.split('\n')) {
    const top = line.match(/^([a-z_]+):\s*(.*)$/);
    if (top) {
      key = top[1];
      out[key] = top[2];
      continue;
    }
    if (key === 'persona' && /^\s{2}\S/.test(line)) {
      out.persona_body = (out.persona_body ?? '') + line.trim() + '\n';
    }
    if (key === 'tools' || out.__inTools) {
      out.__inTools = true;
      const pick = line.match(/^\s{4}-\s+(\S+)/);
      if (pick) (out.picked ??= []).push(pick[1]);
      if (/^\s{2}candidate:/.test(line)) out.__inTools = false;
    }
  }
  return out;
}

const role_profiles = order.map(([id, node], i) => {
  const a = parseAgent(join(AGENTS, `${id}.agent.yaml`));
  const col = i % 3, row = Math.floor(i / 3);
  return {
    role_id: `role-${node}`,
    name: `${a.title ?? id} · ${node}`,
    description: `${a.title ?? id}`,
    persona: (a.persona_body ?? '').trim() || a.persona || '',
    responsibilities: [],
    raci: {},
    constraints: [],
    tools: a.picked ?? [],
    executor_kind: 'api',
    executor_provider: 'zhipu',
    executor_model: 'glm-5',
    capabilities: [],
    handoff_rules: [],
    persona_traits: {},
    state_fields: [],
    can_spawn_tasks: false,
    sub_agents: [],
    metadata: { shadow_agent_id: id },
    collaboration_contract: {
      scope: 'team_member_candidate',
      accepts_from: i === 0 ? [] : [`role-${order[i - 1][1]}`],
      delivers_to: i === order.length - 1 ? [] : [`role-${order[i + 1][1]}`],
      collaboration_style: 'push',
    },
  };
});

const nodePos = order.map(([id, node], i) => ({
  id: node,
  role_id: `role-${node}`,
  position: { x: 50 + (i % 3) * 260, y: 40 + Math.floor(i / 3) * 130 },
}));
const seq = [
  ['coordinator', 'literature', 'direct'],
  ['literature', 'analyst', 'approve'],
  ['analyst', 'designer', 'direct'],
  ['designer', 'runner', 'approve'],
  ['runner', 'decision', 'direct'],
  ['decision', 'writer', 'direct'],
  ['writer', 'reviewer', 'approve'],
  ['reviewer', 'writer', 'conditional'],
];
const team_dag = {
  nodes: nodePos,
  edges: seq.map(([source, target, mode], i) => ({ id: `e${i}`, source, target, mode })),
};

const blueprint = {
  blueprint_id: 'bp-internal-research-paper',
  version: '1.0',
  name: '内置科研论文团 · 8 阶段',
  goal: '输入一个研究主题，8 个内置 agent 按 DAG 协作：主控→文献→精读→实验设计→实验执行→分析决策→论文写作→审稿核查，含 3 道人工审批门和 1 条审稿返工闭环，产出带真实指标与核验过的引用的论文草稿。',
  audience: '想展示团队编排能力、做自动化文献调研与论文初稿的用户',
  mode: 'team',
  role_profiles,
  tool_policies: [],
  knowledge_bindings: [],
  memory_profile: {},
  eval_profile: {},
  publish_profile: { target: 'none', visibility: 'private', publish_ref: '' },
  metadata: {
    template_key: 'internal_research_paper',
    tags: ['学术研究', '论文写作', '内置团队', 'DAG 编排', '人工审批门'],
    cover: { icon: '🧪', accent: '#2E7D6B', tagline: '8 角色 DAG · ShadowFlow 自己的科研团队' },
    demo_prompt: '围绕『大模型在代码审查中的有效性』做一轮文献调研并产出一篇论文初稿',
    team_dag,
  },
  execution_mode: null,
};

const out = join(ROOT, 'config/catalog-templates/app-internal-research.blueprint.json');
writeFileSync(out, JSON.stringify(blueprint, null, 2), 'utf-8');
console.log(`生成蓝图：${out}`);
console.log(`角色 ${role_profiles.length} 个，DAG ${team_dag.edges.length} 条边`);
