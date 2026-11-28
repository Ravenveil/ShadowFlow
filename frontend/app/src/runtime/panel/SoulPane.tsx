/**
 * SoulPane — 右栏「灵魂」tab 内嵌的 Agent 人设只读视图。
 *
 * 用户定调：灵魂不得在前端修改，也不提供任何操作组件 —— 成员切换、
 * 新建、暂停/恢复、删除全部移除，这里只按当前会话上下文展示
 * 名称 / 人设提示词 / 头像 / Claw 绑定。人设内容的变更一律走后端
 * 与 YAML（.shadowflow/agents/*.agent.yaml）。
 *
 * 数据全走真实后端（GET /api/agents/:id、GET /api/cli/detect）；
 * 文案全在 content/views.ts 的 SOUL，组件内零中文零色值。
 */
import { useEffect, useMemo, useState } from 'react';
import { SOUL } from '@/shared/content/views';
import { getAgentDetail, getAgents, getClaws, type AgentBrief } from '@/shared/data/http/generic';
import { normalizeStyle, renderAvatarSvg } from '@/shared/data/avatarStyles';
import { setAgentAvatars } from '@/shared/data/avatarRegistry';
import { AgentAvatar } from '@/shared/ui/avatar';

function hasExplicitAvatar(a: AgentBrief): boolean {
  return !!(a.avatar_style || a.avatar_seed || a.avatar_image);
}

export function SoulPane({ agentHint }: { agentHint?: string }) {
  const [agent, setAgent] = useState<AgentBrief | null>(null);
  const [claws, setClaws] = useState<{ id: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    getAgents()
      .then(async (rows) => {
        if (!alive) return;
        setAgentAvatars(rows);
        const hint = (agentHint ?? '').trim().toLowerCase();
        const matched = hint
          ? rows.find(
              (r) =>
                r.agent_id.toLowerCase() === hint ||
                (r.name ?? '').toLowerCase() === hint ||
                (r.name ?? '').toLowerCase().includes(hint),
            )
          : undefined;
        const target = matched ?? rows[0];
        if (!target) {
          setAgent(null);
          setLoading(false);
          return;
        }
        const detail = await getAgentDetail(target.agent_id).catch(() => null);
        if (!alive) return;
        setAgent(detail);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setAgent(null);
        setLoading(false);
        setError(SOUL.loadFailed);
      });
    getClaws()
      .then((c) => alive && setClaws(c))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [agentHint]);

  const statusText =
    agent?.status === 'paused'
      ? SOUL.statusPaused
      : agent?.status === 'running'
        ? SOUL.statusRunning
        : agent?.status === 'error'
          ? SOUL.statusError
          : SOUL.statusIdle;

  const svg = useMemo(
    () =>
      agent
        ? renderAvatarSvg(
            normalizeStyle(agent.avatar_style),
            agent.avatar_seed ?? '',
            agent.name ?? '',
          )
        : '',
    [agent],
  );
  const clawLabel = agent?.claw_id
    ? (claws.find((c) => c.id === agent.claw_id)?.id ?? agent.claw_id)
    : '';

  return (
    <div className="soul-pane">
      {loading ? (
        <div className="soul-pane-state">{SOUL.loading}</div>
      ) : error ? (
        <div className="soul-pane-error">{error}</div>
      ) : !agent ? (
        <div className="soul-pane-state">{SOUL.pickHint}</div>
      ) : (
        <>
          <div className="soul-pane-head">
            {hasExplicitAvatar(agent) ? (
              <span className="soul-pane-face" dangerouslySetInnerHTML={{ __html: svg }} />
            ) : (
              <AgentAvatar label={agent.name} size={36} status={false} />
            )}
            <div className="soul-pane-id">
              <b>{agent.name}</b>
              <span>
                {SOUL.statusLabel} · {statusText}
              </span>
            </div>
          </div>

          {/* 名称（只读） */}
          <label className="soul-pane-label">{SOUL.name}</label>
          <div className="soul-pane-value">{agent.name}</div>

          {/* 灵魂（只读） */}
          <label className="soul-pane-label">{SOUL.prompt}</label>
          <div className="soul-pane-value soul-pane-text">{agent.soul}</div>

          {/* Claw（只读） */}
          <label className="soul-pane-label">{SOUL.claw}</label>
          <div className="soul-pane-value">{clawLabel || SOUL.clawNone}</div>
        </>
      )}
    </div>
  );
}
