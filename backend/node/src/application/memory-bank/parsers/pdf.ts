/**
 * parsers/pdf.ts — PDF 文本抽取（文献库 2026-11-28 新增）。
 *
 * 用 pdf-parse 抽取每页文本，一页一个 unit（group = "PDF::<文件名>::第 N 页"），
 * 页内空行分段保持段落结构。扫描件（无文本层）给明确错误而不是静默空 unit。
 *
 * pdf-parse v1.1.1 的 index.js 在被 require 时会执行一段调试代码读取
 * ./test/data/05-versions-space.pdf —— 直接引 `pdf-parse/package/lib/pdf-parse.js`
 * 绕过，这是社区惯用做法。
 */

import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { cleanText } from '../text';
import { newUnit } from './text';
import type { Unit } from '../types';

export async function parsePdfUnits(filename: string, data: Buffer): Promise<Unit[]> {
  const parsed = await pdfParse(data);
  const pages: string[] = Array.isArray(parsed.text)
    ? (parsed.text as string[])
    : String(parsed.text ?? '').split(/\f/); // pdfjs 分页符

  const units: Unit[] = [];
  pages.forEach((pageText, index) => {
    const cleaned = cleanText(pageText ?? '');
    if (!cleaned) return;
    const group = `PDF::${filename}::第 ${index + 1} 页`;
    // 页内按空行分段，段与段之间拼回同组；避免一页一大坨影响检索命中精度。
    const paras = cleaned
      .split(/\n\s*\n/)
      .map((p) => cleanText(p))
      .filter(Boolean);
    for (const para of paras.length > 0 ? paras : [cleaned]) {
      units.push(newUnit('pdf_text', para, group, { filename, page: index + 1 }));
    }
  });

  if (units.length === 0) {
    throw new Error(`PDF "${filename}" 没有可抽取的文本层（可能是扫描件，需要 OCR，暂不支持）`);
  }
  return units;
}
