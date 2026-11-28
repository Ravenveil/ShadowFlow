/**
 * NavCard — 左侧导航项的复用卡片（2026-11-28 从「对话」按钮抽出来）。
 *
 * 三态（用户定调）：
 *   素项（未选中）：无边框透明底
 *   悬停：灰色加深（不出红）
 *   选中：白底细边框卡片 + 可选箭头（抽屉型导航项带 ChevronDown）
 */
import type { ReactNode } from "react";

export function NavCard({
  icon,
  label,
  selected = false,
  onClick,
  ariaExpanded,
  title,
}: {
  icon: ReactNode;
  label: string;
  selected?: boolean;
  onClick: () => void;
  ariaExpanded?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      className="sf-nav-card"
      data-selected={selected ? "true" : undefined}
      onClick={onClick}
      aria-expanded={ariaExpanded}
      title={title}
    >
      {icon}
      <span className="sf-nav-card-label">{label}</span>
      {/* 用户定调（2026-11-28）：箭头跟着选中态走 —— 选中出现，取消选中消失。 */}
      {selected ? <ChevronDownGlyph /> : null}
    </button>
  );
}

function ChevronDownGlyph() {
  return (
    <svg
      className="sf-nav-card-caret"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
