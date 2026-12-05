/**
 * KnowledgeView — 知识库（工作台子页）。
 *
 * 搬 legacy MemoryBankPanel + KnowledgePage 添加菜单的完整能力：
 *   上传文件（multipart）→ 来源列表 → 文本检索（BM25+结构）→ 删除来源/删除包，
 *   外加「导入本地文件夹」（后端弹系统选夹器 → 目录批量摄入，checksum 幂等去重）。
 * 选哪个包仍由第二栏（KnowledgePane）决定，这页呈现选中的那一个。
 */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { KNOWLEDGE, SUBVIEW } from '@/shared/content/views';
import {
  createPack,
  deletePack,
  deletePackSource,
  generatePackTranslation,
  getPackSources,
  getPackTranslation,
  getPackTranslationCandidates,
  requestPackTranslationQuestion,
  ingestPackFolder,
  pickNativeDir,
  queryPack,
  uploadPackFile,
  type PackHit,
  type PackSource,
  type PackTranslation,
} from '@/shared/data/http/generic';
import {
  buildFolderTree,
  filterSourcesByFolder,
  flattenFolders,
  isPdfSource,
  sourceKey,
  UNCLASSIFIED,
} from './translation-view';
import { sizeLabel } from '@/shared/ui/format';
import { IconClose, IconSearch } from '@/shared/ui/icons';
import { packKey, packReady, packTitle, packsStore } from './packs';

type Busy = null | 'upload' | 'import' | 'query' | 'delete' | 'translation';

/** 同一候选集合在本次前端会话只问一次；新 PDF 进来会生成新签名再次询问。 */
const seenTranslationPrompts = new Set<string>();

export default function KnowledgeView({
  selected,
  onOpenTranslationDm,
}: {
  selected?: string;
  onOpenTranslationDm?: () => Promise<string | null>;
}) {
  const { items: packs, state } = packsStore.useList();
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sources, setSources] = useState<PackSource[]>([]);
  const [hits, setHits] = useState<PackHit[] | null>(null);
  const [ragBackend, setRagBackend] = useState('');
  const [queryText, setQueryText] = useState('');
  const [confirming, setConfirming] = useState<{ kind: 'pack' | 'source'; id: string; name: string } | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [manuscript, setManuscript] = useState<PackTranslation | null>(null);
  const [manuscriptName, setManuscriptName] = useState('');
  const [translationProgress, setTranslationProgress] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void packsStore.load();
  }, []);

  const active = packs.find((p) => packKey(p) === selected) ?? null;
  const activeId = active ? packKey(active) : '';

  const folderTree = buildFolderTree(sources);
  const visibleSources = filterSourcesByFolder(sources, selectedFolder);
  const pdfSources = visibleSources.filter(isPdfSource);

  /** harness：检测到未生成稿件的 PDF 后，只在翻译讲解员唯一 DM 中问一次。 */
  const maybeAskTranslation = useCallback(
    async (packId: string) => {
      if (!onOpenTranslationDm) return;
      let signature = '';
      try {
        const candidates = await getPackTranslationCandidates(packId);
        if (candidates.length === 0) return;
        signature = `${packId}:${candidates.map((item) => item.sourceId).join(',')}`;
        if (seenTranslationPrompts.has(signature)) return;
        seenTranslationPrompts.add(signature);
        const groupId = await onOpenTranslationDm();
        if (!groupId) {
          seenTranslationPrompts.delete(signature);
          return;
        }
        await requestPackTranslationQuestion(packId, groupId);
      } catch {
        if (signature) seenTranslationPrompts.delete(signature);
      }
    },
    [onOpenTranslationDm],
  );

  const refreshSources = useCallback(
    async (packId: string) => {
      try {
        const list = await getPackSources(packId);
        setSources(Array.isArray(list) ? list : []);
        void maybeAskTranslation(packId);
      } catch {
        setSources([]);
      }
    },
    [maybeAskTranslation],
  );

  /** 来源按包取：包里的原文件才是这一页真正的内容，统计数字只是抬头。 */
  useEffect(() => {
    setSources([]);
    setHits(null);
    setError(null);
    setQueryText('');
    setSelectedFolder(null);
    setSelectedIds(new Set());
    setManuscript(null);
    setManuscriptName('');
    setTranslationProgress(null);
    if (activeId) void refreshSources(activeId);
  }, [activeId, refreshSources]);

  const toggleForm = () => {
    setFormOpen((open) => !open);
    setFormError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy('upload');
    setFormError(null);
    try {
      await createPack({ name: name.trim(), description: description.trim() });
      setName('');
      setDescription('');
      setFormOpen(false);
      setNotice(KNOWLEDGE.created);
      // 让第二栏立刻多一行：两处读同一份快照，这里刷完那边就跟着变。
      await packsStore.load(true);
    } catch {
      setFormError(SUBVIEW.loadFailed);
    } finally {
      setBusy(null);
    }
  };

  /** 上传文件（可多选，逐个传；失败不中断后面的）。 */
  const handleUpload = async (files: FileList | null) => {
    if (!files?.length || !activeId || busy) return;
    setBusy('upload');
    setError(null);
    try {
      for (const f of Array.from(files)) {
        await uploadPackFile(activeId, f);
      }
      await refreshSources(activeId);
      await packsStore.load(true);
    } catch {
      setError(KNOWLEDGE.uploadFailed);
    } finally {
      setBusy(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  /** 导入本地文件夹：后端弹系统选夹器 → 目录批量摄入。 */
  const handleImportFolder = async () => {
    if (!activeId) {
      setNotice(KNOWLEDGE.needPack);
      return;
    }
    setError(null);
    setNotice(KNOWLEDGE.importPicking);
    let dir: string | null = null;
    try {
      dir = await pickNativeDir();
    } catch {
      dir = null;
    }
    setNotice(null);
    if (!dir) return;
    setBusy('import');
    try {
      const d = await ingestPackFolder(activeId, dir);
      setNotice(KNOWLEDGE.imported(d.ingested, d.deduplicated, d.skipped, d.failed));
      await refreshSources(activeId);
      await packsStore.load(true);
    } catch {
      setError(KNOWLEDGE.loadFailed);
    } finally {
      setBusy(null);
    }
  };

  const handleQuery = async () => {
    const q = queryText.trim();
    if (!q || !activeId || busy) return;
    setBusy('query');
    setError(null);
    try {
      const res = await queryPack(activeId, q);
      setHits(res.hits);
      setRagBackend(res.ragBackend);
    } catch {
      setError(KNOWLEDGE.searchFailed);
    } finally {
      setBusy(null);
    }
  };

  /** 勾选/取消单篇 PDF；非 PDF 来源不参与生成。 */
  const toggleSource = (id: string) => {
    if (!id) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** 整文件夹勾选/取消（含子目录），只作用于 PDF。 */
  const toggleFolder = (folder: string) => {
    const ids = filterSourcesByFolder(sources, folder).filter(isPdfSource).map(sourceKey).filter(Boolean);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = ids.length > 0 && ids.every((id) => next.has(id));
      for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  /** harness：逐篇调用后端生成，前端只负责进度与结果展示。 */
  const handleGenerate = async () => {
    if (!activeId || busy || selectedIds.size === 0) return;
    setBusy('translation');
    setError(null);
    setNotice(null);
    const ids = Array.from(selectedIds);
    let done = 0;
    let firstSuccess: PackTranslation | null = null;
    let firstSource: PackSource | undefined;
    const failed: string[] = [];
    for (const id of ids) {
      const source = sources.find((item) => sourceKey(item) === id);
      setTranslationProgress(KNOWLEDGE.generating(done, ids.length));
      try {
        const result = await generatePackTranslation(activeId, id);
        done += 1;
        if (!firstSuccess) {
          firstSuccess = result;
          firstSource = source;
        }
      } catch {
        failed.push(source?.filename ?? source?.source_name ?? id);
      }
    }
    if (firstSuccess) {
      setManuscript(firstSuccess);
      setManuscriptName(firstSource?.filename ?? firstSource?.source_name ?? '');
    }
    setNotice(KNOWLEDGE.generated(done));
    if (failed.length > 0) setError(KNOWLEDGE.generateFailed(failed.join('、')));
    setTranslationProgress(null);
    setSelectedIds(new Set());
    setBusy(null);
    await packsStore.load(true);
  };

  const openManuscript = async (source: PackSource) => {
    if (!activeId) return;
    const id = sourceKey(source);
    setError(null);
    setNotice(KNOWLEDGE.loadingManuscript);
    try {
      const saved = await getPackTranslation(activeId, id);
      if (saved) {
        setManuscript(saved);
        setManuscriptName(source.filename ?? source.source_name ?? id);
      } else {
        setNotice(KNOWLEDGE.noManuscript);
      }
    } catch {
      setError(KNOWLEDGE.generateFailed(source.filename ?? id));
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirming) return;
    setBusy('delete');
    setError(null);
    try {
      if (confirming.kind === 'pack') {
        await deletePack(confirming.id);
        setConfirming(null);
        setNotice(KNOWLEDGE.deletedPack);
        await packsStore.load(true);
      } else if (activeId) {
        await deletePackSource(activeId, confirming.id);
        setConfirming(null);
        setNotice(KNOWLEDGE.deletedSource);
        await refreshSources(activeId);
        await packsStore.load(true);
      }
    } catch {
      setError(KNOWLEDGE.loadFailed);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="subview">
      <header className="subview-head">
        <h1 className="subview-title">{active ? packTitle(active) : KNOWLEDGE.title}</h1>
        {active?.description ? <p className="subview-blurb">{active.description}</p> : null}
      </header>

      <div className="subview-toolbar">
        <button className="subview-btn" type="button" onClick={() => fileInputRef.current?.click()} disabled={!activeId || busy === 'upload'}>
          {busy === 'upload' ? KNOWLEDGE.uploading : KNOWLEDGE.upload}
        </button>
        <button className="subview-btn" type="button" onClick={() => void handleImportFolder()} disabled={!activeId || busy === 'import'}>
          {busy === 'import' ? KNOWLEDGE.importing : KNOWLEDGE.importFolder}
        </button>
        <button
          className="subview-btn"
          type="button"
          data-primary="true"
          onClick={() => void handleGenerate()}
          disabled={!activeId || busy !== null || selectedIds.size === 0}
        >
          {translationProgress ?? KNOWLEDGE.generate}
        </button>
        <button className="subview-btn" type="button" onClick={toggleForm}>
          {KNOWLEDGE.create}
        </button>
        {active ? (
          <>
            <span className="subview-tag" data-on={packReady(active) ? 'true' : undefined}>
              {packReady(active) ? KNOWLEDGE.statusActive : KNOWLEDGE.statusOther}
            </span>
            <span className="subview-tag">{KNOWLEDGE.sources(active.stats?.sources ?? sources.length)}</span>
            <span className="subview-tag">{KNOWLEDGE.chunks(active.stats?.chunks ?? 0)}</span>
          </>
        ) : null}
        {notice ? <span className="subview-tag">{notice}</span> : null}
      </div>

      {/* 隐藏的文件选择器：按钮点它 */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={(e) => void handleUpload(e.target.files)}
        style={{ display: 'none' }}
        aria-label={KNOWLEDGE.upload}
      />

      {error ? <div className="subview-state">{error}</div> : null}

      {activeId ? (
        <>
          {/* 检索行 */}
          <div className="kb-queryrow">
            <div className="kb-query">
              <IconSearch size={13} />
              <input
                value={queryText}
                onChange={(e) => setQueryText(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleQuery();
                }}
                placeholder={KNOWLEDGE.searchPlaceholder}
                aria-label={KNOWLEDGE.searchPlaceholder}
              />
              <button
                className="subview-btn"
                type="button"
                data-primary="true"
                onClick={() => void handleQuery()}
                disabled={busy === 'query' || !queryText.trim()}
              >
                {busy === 'query' ? KNOWLEDGE.searching : KNOWLEDGE.searchBtn}
              </button>
            </div>
            {ragBackend ? <span className="subview-tag">{KNOWLEDGE.ragBackend(ragBackend)}</span> : null}
          </div>

          {/* 三栏：二级文件夹树 | 来源（可勾选） | 检索结果 / 翻译讲解稿 */}
          <div className="kb-cols kb-cols--library">
            <div className="kb-col kb-tree">
              <p className="kb-coltitle">{KNOWLEDGE.folderAll}</p>
              <button
                type="button"
                className="kb-treerow"
                data-active={selectedFolder === null ? 'true' : undefined}
                onClick={() => {
                  setSelectedFolder(null);
                  setManuscript(null);
                }}
              >
                {KNOWLEDGE.folderAll}（{sources.length}）
              </button>
              {folderTree.flatMap((root) =>
                flattenFolders([root]).map((node) => (
                  <button
                    key={node.path || UNCLASSIFIED}
                    type="button"
                    className="kb-treerow"
                    data-active={selectedFolder === node.path ? 'true' : undefined}
                    style={{ paddingLeft: 8 + node.path.split('/').filter(Boolean).length * 12 }}
                    onClick={() => {
                      setSelectedFolder(node.path);
                      setManuscript(null);
                    }}
                  >
                    {node.name}（{node.sources.length}）
                  </button>
                )),
              )}
            </div>

            <div className="kb-col">
              <p className="kb-coltitle">{KNOWLEDGE.sources(visibleSources.length)}</p>
              {visibleSources.map((source) => {
                const id = sourceKey(source);
                const pdf = isPdfSource(source);
                return (
                  <div className="kb-srcrow" key={id || source.filename}>
                    {pdf ? (
                      <input
                        type="checkbox"
                        className="kb-srccheck"
                        checked={selectedIds.has(id)}
                        onChange={() => toggleSource(id)}
                        aria-label={KNOWLEDGE.selectPdf}
                      />
                    ) : null}
                    <span className="kb-srcname" title={source.filename}>
                      {source.filename ?? source.source_name ?? source.source_id ?? ''}
                    </span>
                    <span className="kb-pill" data-kind={source.ingest_status === 'done' || !source.ingest_status ? 'ok' : 'busy'}>
                      {source.ingest_status ?? 'done'}
                    </span>
                    <span className="kb-srcmeta">
                      {KNOWLEDGE.chunks(source.chunk_count ?? 0)} · {sizeLabel(source.size_bytes ?? 0)}
                    </span>
                    {pdf ? (
                      <button
                        className="kb-srcdel"
                        type="button"
                        aria-label={KNOWLEDGE.openManuscript}
                        title={KNOWLEDGE.openManuscript}
                        onClick={() => void openManuscript(source)}
                      >
                        {KNOWLEDGE.openManuscript}
                      </button>
                    ) : null}
                    <button
                      className="kb-srcdel"
                      type="button"
                      aria-label={KNOWLEDGE.deleteSource}
                      title={KNOWLEDGE.deleteSource}
                      onClick={() =>
                        setConfirming({
                          kind: 'source',
                          id: source.source_id ?? '',
                          name: source.filename ?? source.source_name ?? '',
                        })
                      }
                    >
                      <IconClose size={12} />
                    </button>
                  </div>
                );
              })}
              {visibleSources.length === 0 ? <p className="kb-hint">{KNOWLEDGE.sourcesEmpty}</p> : null}
              <p className="kb-hint kb-hint--soft">{KNOWLEDGE.supportHint}</p>
            </div>

            <div className="kb-col">
              <div className="kb-colhead">
                <p className="kb-coltitle">
                  {manuscript
                    ? KNOWLEDGE.manuscriptTitle(manuscriptName)
                    : hits
                      ? KNOWLEDGE.resultsTitle(hits.length)
                      : KNOWLEDGE.searchPlaceholder}
                </p>
                {manuscript ? (
                  <button
                    className="kb-srcdel"
                    type="button"
                    aria-label={KNOWLEDGE.cancel}
                    onClick={() => setManuscript(null)}
                  >
                    <IconClose size={12} />
                  </button>
                ) : null}
              </div>

              {manuscript ? (
                <div className="kb-manuscript">
                  <p className="kb-hint kb-hint--soft">{KNOWLEDGE.formulaHint}</p>
                  {manuscript.manuscript.sections.map((section, sectionIndex) => (
                    <div className="kb-mssection" key={`${section.headingPath.join('/')}-${sectionIndex}`}>
                      {section.headingPath.map((heading, index) => (
                        <h3 className="kb-msheading" key={`${heading}-${index}`}>
                          {heading}
                        </h3>
                      ))}
                      <div className="kb-msgrid">
                        <div className="kb-mscell kb-mshead">{KNOWLEDGE.columnSource}</div>
                        <div className="kb-mscell kb-mshead">{KNOWLEDGE.columnTranslation}</div>
                        <div className="kb-mscell kb-mshead">{KNOWLEDGE.columnExplanation}</div>
                        {section.pairs.map((pair) => (
                          <Fragment key={pair.id}>
                            <div className="kb-mscell">{pair.source}</div>
                            <div className="kb-mscell">{pair.translation}</div>
                            <div className="kb-mscell">{pair.explanation}</div>
                          </Fragment>
                        ))}
                      </div>
                      {section.pairs.flatMap((pair) =>
                        pair.figures.map((figure) => (
                          <div className="kb-msfigure" key={`${pair.id}-${figure.id}`}>
                            <strong>{KNOWLEDGE.figureExplanation}（{figure.label}）</strong>
                            <p className="kb-hint kb-hint--soft">{figure.caption}</p>
                            <p>{figure.explanation}</p>
                          </div>
                        )),
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  {hits?.map((hit, i) => (
                    <div className="kb-hit" key={i}>
                      <div className="kb-hithead">
                        <span className="kb-hitsrc" title={hit.citation ?? hit.source}>
                          {hit.source}
                        </span>
                        <span className="kb-pill">{hit.kind ?? 'text'}</span>
                        <span className="kb-hitscore">score {(hit.score ?? 0).toFixed(3)}</span>
                      </div>
                      <p className="kb-hittext">{hit.text}</p>
                      {hit.retrieval_channels && hit.retrieval_channels.length > 0 ? (
                        <p className="kb-hitchan">{hit.retrieval_channels.join(' · ')}</p>
                      ) : null}
                    </div>
                  ))}
                  {hits !== null && hits.length === 0 ? <p className="kb-hint">{KNOWLEDGE.hitsEmpty}</p> : null}
                </>
              )}
            </div>
          </div>
        </>
      ) : null}

      {formOpen ? (
        <div className="subview-form">
          <form onSubmit={submit}>
            <label>
              <span className="subview-tag">{KNOWLEDGE.createName}</span>
              <input
                className="subview-input"
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                required
              />
            </label>
            <label>
              <span className="subview-tag">{KNOWLEDGE.createDesc}</span>
              <textarea
                className="subview-textarea"
                value={description}
                onChange={(event) => setDescription(event.currentTarget.value)}
              />
            </label>
            {formError ? <div className="subview-state">{formError}</div> : null}
            <div className="subview-toolbar">
              <button className="subview-btn" type="submit" data-primary="true" disabled={busy !== null}>
                {KNOWLEDGE.createSubmit}
              </button>
              <button className="subview-btn" type="button" onClick={toggleForm} disabled={busy !== null}>
                {KNOWLEDGE.cancel}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* 删除确认（legacy NeoConfirmModal 的轻量版） */}
      {confirming ? (
        <div className="kb-mask" onClick={() => setConfirming(null)}>
          <div className="kb-confirm" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <p>{confirming.kind === 'pack' ? KNOWLEDGE.confirmDeletePack(confirming.name) : KNOWLEDGE.confirmDeleteSource(confirming.name)}</p>
            <div className="kb-confirm-actions">
              <button className="subview-btn" type="button" onClick={() => setConfirming(null)}>
                {KNOWLEDGE.cancel}
              </button>
              <button
                className="subview-btn"
                type="button"
                data-danger="true"
                disabled={busy === 'delete'}
                onClick={() => void handleConfirmDelete()}
              >
                {KNOWLEDGE.confirm}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {state === 'error' ? (
        <div className="subview-state">
          <span>{KNOWLEDGE.loadFailed}</span>
          <button className="subview-btn" type="button" onClick={() => void packsStore.load(true)}>
            {SUBVIEW.retry}
          </button>
        </div>
      ) : null}
    </section>
  );
}
