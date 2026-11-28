/**
 * MessageRail — 聊天区左缘的消息流圆点导航（ZCode 式，2026-11-28）。
 *
 * 一列圆点 = 每条用户消息（实心橙）/ 助手回复（空心灰），按内容高度定位。
 * 悬停某个圆点 → 旁侧浮现该条消息的预览卡；点击 → 平滑滚到那条消息；
 * 视口所在消息的圆点高亮放大。与右缘的 TurnRail（轮次滑轨）互补。
 *
 * 定位与重算机制与 TurnRail 同款：MutationObserver/ResizeObserver 驱动 layout。
 */
import { useEffect, useRef, useState } from 'react';
import type { TimelineMessage } from './chat-api';

interface Dot {
  /** 内容坐标（scrollY 值）。 */
  anchor: number;
  /** 预览文本。 */
  text: string;
  kind: 'user' | 'assistant';
  /** 助手消息的署名（谁说的）。 */
  who: string;
}

const PREVIEW_MAX = 180;

function plainText(s: string | undefined): string {
  return String(s ?? '')
    .replace(/[#*`>\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function MessageRail({ messages }: { messages: TimelineMessage[] }) {
  const railRef = useRef<HTMLDivElement>(null);
  const [dots, setDots] = useState<Dot[]>([]);
  const dotsRef = useRef<Dot[]>([]);
  const [active, setActive] = useState(-1);
  const [hover, setHover] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState(0);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
   
    const host = rail.parentElement;
    if (!host) return;
   

    let scrollEl: HTMLElement | null = null;
    let raf = 0;

    const layout = () => {
      raf = 0;
      const sc = host.querySelector<HTMLElement>('.sf-chat-scroll');
      if (!sc) return;
     
      if (sc !== scrollEl) {
        scrollEl?.removeEventListener('scroll', onScroll);
        scrollEl = sc;
        sc.addEventListener('scroll', onScroll, { passive: true });
      }
      const contentH = sc.scrollHeight || 1;
      const userEls = Array.from(sc.querySelectorAll<HTMLElement>('.sf-user-message'));
      const agentEls = Array.from(sc.querySelectorAll<HTMLElement>('.sf-agent-message'));
      let ui = 0;
      let ai = 0;
      const next: Dot[] = [];
      for (const m of messages) {
        if (m.kind === 'user_turn') {
          const el = userEls[ui];
          ui += 1;
          if (el) {
            const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
            next.push({ anchor: top, text: plainText(m.text), kind: 'user', who: '我' });
          }
        } else if (m.kind === 'assistant_text') {
          const el = agentEls[ai];
          ai += 1;
          if (el) {
            const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
            next.push({
              anchor: top,
              text: plainText(m.body ?? m.text),
              kind: 'assistant',
              who: m.sender_name ?? 'Agent',
            });
          }
        }
      }
      dotsRef.current = next;
      setDots(next);
      updateActive(sc.scrollTop, next);
    };

    const updateActive = (scrollTop: number, list: Dot[] = dotsRef.current) => {
      const probe = scrollTop + 60;
      let idx = -1;
      for (let i = 0; i < list.length; i += 1) {
        if (list[i].anchor <= probe) idx = i;
        else break;
      }
      setActive(list.length ? idx : -1);
    };

    const onScroll = () => {
      if (!scrollEl) return;
      updateActive(scrollEl.scrollTop);
    };

    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(layout);
    };

    const mo = new MutationObserver(schedule);
    mo.observe(host, { childList: true, subtree: true, characterData: true });
    const ro = new ResizeObserver(schedule);
    ro.observe(host);
    window.addEventListener('resize', schedule);
    schedule();

    return () => {
      mo.disconnect();
      ro.disconnect();
      window.removeEventListener('resize', schedule);
      scrollEl?.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, messages]);

  const scrollTo = (top: number) => {
    const sc = railRef.current?.parentElement?.querySelector<HTMLElement>('.sf-chat-scroll');
    sc?.scrollTo({ top: Math.max(0, top - 12), behavior: 'smooth' });
  };

  return (
    <div className="sf-msg-rail" ref={railRef} data-empty={dots.length ? undefined : 'true'} aria-label="消息导航">
      {dots.map((d, i) => (
        <button
          key={`${d.anchor}-${i}`}
          type="button"
          className={`sf-msg-dot ${d.kind}`}
          data-active={i === active ? 'true' : undefined}
          style={{ top: `${(d.anchor / Math.max(1, railRef.current?.parentElement?.querySelector<HTMLElement>('.sf-chat-scroll')?.scrollHeight || 1)) * 100}%` }}
          onClick={() => scrollTo(d.anchor)}
          onMouseEnter={(e) => {
            setHover(i);
            setHoverY(e.currentTarget.offsetTop);
          }}
          onMouseLeave={() => setHover(null)}
          aria-label={`${d.kind === 'user' ? '我' : d.who}：${d.text.slice(0, 30)}`}
        />
      ))}
      {hover !== null && dots[hover] ? (
        <div className="sf-msg-preview" style={{ top: Math.max(0, hoverY - 8) }}>
          <strong>{dots[hover].who}</strong>
          <p>{dots[hover].text.slice(0, PREVIEW_MAX) || '（空消息）'}</p>
        </div>
      ) : null}
    </div>
  );
}
