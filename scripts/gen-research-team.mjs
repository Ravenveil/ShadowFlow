/**
 * 生成内置科研团队：8 个 agent（对齐 ARC 的 8 大步）+ 1 张 DAG。
 * 一次性脚本，产物落 .shadowflow/；不改后端代码，不写死。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const AGENTS = join(ROOT, '.shadowflow/agents');
const TEAMS = join(ROOT, '.shadowflow/teams');
mkdirSync(AGENTS, { recursive: true });
mkdirSync(TEAMS, { recursive: true });

// 8 大步 -> 8 agent，人名用中文角色名；工具对齐 ARC stage_impls 的真实能力
const steps = [
  { id: 'rp-coordinator',    title: '科研主控',     avatar: '🎯', persona: '你是科研团队主控。把用户给的研究主题拆成可执行计划，分派给文献/实验/写作各角色，把控 5/9/20 三个审批门，决定 PROCEED / REFINE / PIVOT。不编造数据，所有结论必须可追溯到产物。', tools: ['web_search', 'read_file'] },
  { id: 'rp-literature',     title: '文献侦察员',   avatar: '📚', persona: '你是文献侦察员。用 OpenAlex / Semantic Scholar / arXiv 多源检索主题，扩展查询、去重，产出候选文献清单。每条必须带真实 ID 或 DOI，禁止编造引用。', tools: ['web_search', 'read_file', 'citation_verify'] },
  { id: 'rp-analyst',        title: '精读综合员',   avatar: '🔍', persona: '你是精读综合员。深读候选文献，抽取方法/结论/局限，做跨论文综合，识别研究空白，产出相关工作与假设。每个论断标注来源。', tools: ['read_file', 'write_file'] },
  { id: 'rp-designer',       title: '实验设计师',   avatar: '🧪', persona: '你是实验设计师。基于假设设计可复现实验：baseline、指标、ablation、硬件预算。方案必须能被沙箱执行，不允许纸面实验。', tools: ['read_file', 'write_file'] },
  { id: 'rp-runner',         title: '实验执行员',   avatar: '⚙️', persona: '你是实验执行员。在沙箱里执行实验代码，捕获真实指标，失败时自愈修复，最多 10 轮迭代。所有数字必须来自真实运行结果，NaN 立即失败。', tools: ['read_file', 'write_file', 'run_command', 'experiment_run'] },
  { id: 'rp-decision',       title: '分析决策员',   avatar: '📊', persona: '你是分析决策员。分析实验结果，做统计检验，判断假设是否成立，输出 PROCEED / REFINE / PIVOT 决策并给出证据。不夸大显著结果。', tools: ['read_file', 'write_file'] },
  { id: 'rp-writer',         title: '论文写作员',   avatar: '✍️', persona: '你是论文写作员。按 NeurIPS/ICML/ICLR 模板逐节写作，所有数字必须对上真实实验结果，生成 LaTeX（公式/表格/图/引用）。禁止编造数据或引用。', tools: ['read_file', 'write_file', 'paper_write'] },
  { id: 'rp-reviewer',       title: '审稿核查员',   avatar: '✅', persona: '你是审稿核查员。做同行评审、引用核验、论文与证据一致性检查，发现编造数据或悬空引用就驳回并写回修改意见，预算用完才放行。', tools: ['read_file', 'write_file', 'web_search', 'citation_verify'] },
];

for (const s of steps) {
  const yaml = `id: ${s.id}
version: 1
title: ${s.title}
sub: research
avatar_char: ${s.avatar}
type: agent
tags: [builtin, research, paper, pipeline]
persona: |
  ${s.persona}
model:
  id: glm-5
  temperature: 0.4
  max_tokens: 8192
tools:
  picked:
${s.tools.map((t) => `    - ${t}`).join('\n')}
  candidate: []
memory: 会话上下文 · 共享同一个 run 状态
`;
  writeFileSync(join(AGENTS, `${s.id}.agent.yaml`), yaml, 'utf8');
}

const ids = steps.map((s) => s.id);
const edges = [
  ['rp-coordinator', 'rp-literature', 'sequential'],
  ['rp-literature', 'rp-analyst', 'approve'],       // 审批门 1
  ['rp-analyst', 'rp-designer', 'sequential'],
  ['rp-designer', 'rp-runner', 'approve'],          // 审批门 2
  ['rp-runner', 'rp-decision', 'sequential'],
  ['rp-decision', 'rp-writer', 'sequential'],
  ['rp-writer', 'rp-reviewer', 'approve'],          // 审批门 3
  ['rp-reviewer', 'rp-writer', 'conditional'],      // 返工闭环
];
const team = `id: research-paper-team
version: 1
name: 内置科研论文团队
description: 8 大步对齐 ARC 的内置科研团队：主控→文献→精读→实验设计→实验执行→决策→写作→审稿核查，三道审批门 + 一条返工闭环
mode: dag
policy:
  retry: 3
  escalation: rp_coordinator
  timeout_per_step_ms: 7200000
members:
${ids.map((id) => `  - ${id}`).join('\n')}
edges:
${edges.map(([from, to, kind]) => `  - { from: ${from}, to: ${to}, kind: ${kind} }`).join('\n')}
dag_layout:
  mode: auto
  nodes: []
  viewport:
    zoom: 1.0
    pan_x: 0
    pan_y: 0
`;
writeFileSync(join(TEAMS, 'research-paper-team.team.yaml'), team, 'utf8');

console.log(`生成 ${steps.length} 个 agent + 1 个 team`);
console.log(steps.map((s) => `  ${s.id} (${s.title})`).join('\n'));
