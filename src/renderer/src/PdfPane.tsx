import { useCallback, useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import { EventBus, PDFFindController, PDFLinkService, PDFViewer, ScrollMode, SpreadMode } from 'pdfjs-dist/web/pdf_viewer.mjs'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?worker'
import { ArrowDown, ArrowUp, ChevronDown, Download, ExternalLink, FileText, Minus, Moon, Plus, Presentation, Search, X } from 'lucide-react'
import type { PdfBox, SourcePos } from '../../shared/types'
import { compile, stopCompile } from './actions'
import { api, bridge } from './api'
import { editor } from './cm/editor'
import { Logs } from './Logs'
import { get, saveSettings, set, useStore } from './store'
import { attempt, Dropdown, Head, Item, Sep } from './ui'
import { $t } from './i18n'

const worker = new pdfjs.PDFWorker({ port: new PdfWorker() as unknown as null })
const ASSET = (d: string) => new URL(`pdfjs/${d}/`, location.href.split('#')[0]).href
export const loadPdf = (data: Uint8Array) => pdfjs.getDocument({ data, worker, cMapUrl: ASSET('cmaps'), cMapPacked: true, standardFontDataUrl: ASSET('standard_fonts'), wasmUrl: ASSET('wasm'), iccUrl: ASSET('iccs'), enableXfa: false })

interface Inst { viewer: PDFViewer; bus: EventBus; container: HTMLDivElement; task: ReturnType<typeof loadPdf>; find: PDFFindController }

/** pdf.js のビューワ。再コンパイル時は新しい文書を裏で描画してから差し替え、ちらつきとスクロール位置のずれを防ぐ */
export function PdfView({ data, onInverse, zoomRef, onPage, onScale }: {
  data: Uint8Array | null
  onInverse?: (page: number, x: number, y: number) => void
  zoomRef: React.RefObject<Controls | null>
  onPage: (p: number, n: number) => void
  onScale: (s: string, n: number) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const cur = useRef<Inst | null>(null)
  const scale = useRef('page-width')
  const cb = useRef({ onInverse, onPage, onScale })
  cb.current = { onInverse, onPage, onScale }

  useEffect(() => {
    if (!data || !host.current) return
    let dead = false
    const container = document.createElement('div')
    container.className = 'pdf-scroll'
    container.tabIndex = 0
    const inner = document.createElement('div')
    inner.className = 'pdfViewer'
    container.append(inner)
    const old = cur.current
    if (old) container.style.visibility = 'hidden'
    host.current.append(container)
    const bus = new EventBus()
    const link = new PDFLinkService({ eventBus: bus, externalLinkTarget: 2, externalLinkRel: 'noopener noreferrer' })
    const find = new PDFFindController({ eventBus: bus, linkService: link })
    const viewer = new PDFViewer({ container, viewer: inner, eventBus: bus, linkService: link, findController: find, annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE, removePageBorders: false })
    link.setViewer(viewer)
    const task = loadPdf(data.slice())
    const inst: Inst = { viewer, bus, container, task, find }
    const destroy = (i: Inst) => { i.container.remove(); i.viewer.setDocument(null as never); void i.task.destroy() }
    let swapped = false
    const swap = () => {
      if (swapped || dead) return
      swapped = true
      container.style.visibility = ''
      cur.current = inst
      if (old) destroy(old)
      cb.current.onPage(viewer.currentPageNumber, viewer.pagesCount)
    }
    bus.on('pagesinit', () => {
      // 非表示中は幅が 0 なので、倍率は表示されたとき(ResizeObserver)に決める
      if (container.clientWidth) viewer.currentScaleValue = scale.current
      container.scrollTop = old?.container.scrollTop ?? 0
      container.scrollLeft = old?.container.scrollLeft ?? 0
      setTimeout(swap, 1200)
    })
    bus.on('pagerendered', () => requestAnimationFrame(swap))
    bus.on('pagechanging', (e: { pageNumber: number }) => cur.current === inst && cb.current.onPage(e.pageNumber, viewer.pagesCount))
    bus.on('scalechanging', (e: { scale: number; presetValue?: string }) => cb.current.onScale(e.presetValue ?? String(e.scale), e.scale))
    task.promise.then(doc => {
      if (dead) return
      viewer.setDocument(doc)
      link.setDocument(doc)
    }).catch(() => { if (!dead) container.remove() })
    container.addEventListener('dblclick', e => {
      const pageEl = (e.target as Element).closest<HTMLElement>('.page')
      if (!pageEl || !cb.current.onInverse) return
      const n = +pageEl.dataset.pageNumber!
      const pv = viewer.getPageView(n - 1)
      const r = pageEl.querySelector('.canvasWrapper')?.getBoundingClientRect() ?? pageEl.getBoundingClientRect()
      const [x, y] = pv.viewport.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top)
      const [x0, , , y1] = pv.viewport.viewBox
      cb.current.onInverse(n, x - x0, y1 - y)
    })
    container.addEventListener('wheel', e => {
      if (!e.ctrlKey) return
      e.preventDefault()
      if (e.deltaY < 0) viewer.increaseScale()
      else viewer.decreaseScale()
      scale.current = viewer.currentScaleValue
    }, { passive: false })
    return () => {
      dead = true
      // 差し替え前に破棄された場合だけ片付ける(差し替え後は次の文書が片付ける)
      if (!swapped) destroy(inst)
    }
  }, [data])
  useEffect(() => () => {
    const c = cur.current
    if (c) { c.container.remove(); c.viewer.setDocument(null as never); void c.task.destroy(); cur.current = null }
  }, [])
  useEffect(() => {
    let w = 0
    const ro = new ResizeObserver(([e]) => {
      if (Math.abs(e.contentRect.width - w) < 1) return
      const shown = w === 0
      w = e.contentRect.width
      const v = cur.current?.viewer
      if (v && w > 0 && v.pagesCount && (shown || /^page-|^auto/.test(scale.current))) v.currentScaleValue = scale.current
    })
    ro.observe(host.current!)
    return () => ro.disconnect()
  }, [])
  zoomRef.current = {
    setScale: s => { scale.current = s; if (cur.current) cur.current.viewer.currentScaleValue = s },
    step: d => { const v = cur.current?.viewer; if (v) { if (d > 0) v.increaseScale(); else v.decreaseScale(); scale.current = v.currentScaleValue } },
    page: n => { const v = cur.current?.viewer; if (v && n >= 1 && n <= v.pagesCount) v.currentPageNumber = n },
    current: () => cur.current?.viewer.currentPageNumber ?? 1,
    topPos: () => {
      const i = cur.current
      if (!i || !i.viewer.pagesCount) return null
      const n = i.viewer.currentPageNumber
      const pv = i.viewer.getPageView(n - 1)
      const r = i.container.getBoundingClientRect(), pr = (pv.div as HTMLElement).getBoundingClientRect()
      const y = Math.max(0, Math.min(pr.height, r.top + r.height / 3 - pr.top))
      const [, py] = pv.viewport.convertToPdfPoint(pr.width / 2, y)
      const [x0, , x1, y1] = pv.viewport.viewBox
      return { page: n, x: (x1 - x0) / 2, y: y1 - py }
    },
    highlight: boxes => {
      const i = cur.current
      if (!i || !boxes.length) return
      const n = boxes[0].page
      const pv = i.viewer.getPageView(n - 1)
      if (!pv) return
      const [x0, , , y1] = pv.viewport.viewBox
      let first: HTMLElement | null = null
      for (const b of boxes.filter(b => b.page === n)) {
        const [ax, ay] = pv.viewport.convertToViewportPoint(x0 + b.h, y1 - b.v)
        const [bx, by] = pv.viewport.convertToViewportPoint(x0 + b.h + b.W, y1 - b.v + b.H)
        const el = document.createElement('div')
        el.className = 'pdf-mark'
        Object.assign(el.style, { left: Math.min(ax, bx) - 2 + 'px', top: Math.min(ay, by) - 2 + 'px', width: Math.abs(bx - ax) + 4 + 'px', height: Math.abs(by - ay) + 4 + 'px' })
        ;(pv.div as HTMLElement).append(el)
        first ??= el
        setTimeout(() => el.remove(), 2200)
      }
      if (first) {
        const r = first.getBoundingClientRect(), c = i.container.getBoundingClientRect()
        i.container.scrollTop += r.top - c.top - c.height / 3
      }
    },
    find: (query, again, back) => cur.current?.bus.dispatch('find', { source: null, type: again ? 'again' : '', query, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: back, matchDiacritics: false }),
    present: async () => {
      const i = cur.current
      if (!i || !host.current) return
      const page = i.viewer.currentPageNumber
      await host.current.requestFullscreen()
      const go = (d: number) => { const n = i.viewer.currentPageNumber + d; if (n >= 1 && n <= i.viewer.pagesCount) i.viewer.currentPageNumber = n }
      i.viewer.scrollMode = ScrollMode.PAGE
      i.viewer.spreadMode = SpreadMode.NONE
      const fit = () => { i.viewer.currentScaleValue = 'page-fit'; i.viewer.currentPageNumber = page }
      setTimeout(fit, 150)
      const key = (e: KeyboardEvent) => {
        if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) go(1)
        else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) go(-1)
        else return
        e.preventDefault()
      }
      const click = (e: MouseEvent) => !(e.target as Element).closest('a') && go(1)
      window.addEventListener('keydown', key, true)
      i.container.addEventListener('click', click)
      const end = () => {
        if (document.fullscreenElement) return
        document.removeEventListener('fullscreenchange', end)
        window.removeEventListener('keydown', key, true)
        i.container.removeEventListener('click', click)
        i.viewer.scrollMode = ScrollMode.VERTICAL
        i.viewer.currentScaleValue = scale.current
      }
      document.addEventListener('fullscreenchange', end)
    }
  }
  return <div className="pdf-host" ref={host} />
}
export interface Controls {
  setScale(s: string): void; step(d: number): void; page(n: number): void; current(): number
  topPos(): { page: number; x: number; y: number } | null
  highlight(b: PdfBox[]): void; find(q: string, again: boolean, back: boolean): void; present(): Promise<void>
}
let mainControls: Controls | null = null
/** PDF の現在位置 → ソース */
export function syncFromPdf() {
  const t = mainControls?.topPos(), p = get().project
  if (t && p) void attempt(api.inverse(p.id, t.page, t.x, t.y))
}

const PRESETS = [0.5, 0.75, 1, 1.5, 2, 4]

export function PdfPane({ standalone }: { standalone?: boolean }) {
  const { project, pdfVersion, hasPdf, showLogs, compiling, result, settings, layout } = useStore()
  const [data, setData] = useState<Uint8Array | null>(null)
  const [page, setPage] = useState({ p: 1, n: 0 })
  const [pageText, setPageText] = useState<string | null>(null)
  const [zoom, setZoom] = useState({ preset: 'page-width', n: 1 })
  const [finding, setFinding] = useState(false)
  const [q, setQ] = useState('')
  const ctl = useRef<Controls | null>(null)
  const id = project!.id
  const reload = useCallback(async () => {
    const d = await attempt(api.readPdf(id))
    if (d && get().project?.id === id) setData(d)
  }, [id])
  useEffect(() => { if (hasPdf) void reload() }, [pdfVersion, hasPdf, reload])
  useEffect(() => {
    if (!standalone) mainControls = ctl.current
    const off = [
      bridge.on('pdf-goto', (e: { id: string; boxes: PdfBox[] }) => e.id === id && ctl.current?.highlight(e.boxes)),
      standalone ? bridge.on('pdf-updated', (e: { id: string }) => e.id === id && void reload()) : () => {}
    ]
    return () => off.forEach(f => f())
  }, [id, standalone, reload])
  useEffect(() => {
    if (!standalone) return
    const h = (e: KeyboardEvent) => { if (e.ctrlKey && e.key === 'f') { e.preventDefault(); setFinding(true) } }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [standalone])
  const entries = result?.entries ?? []
  const errors = entries.filter(e => e.level === 'error').length
  const warnings = entries.length - errors
  const onPage = useCallback((p: number, n: number) => setPage({ p, n }), [])
  const onScale = useCallback((preset: string, n: number) => setZoom({ preset, n }), [])
  const logs = showLogs && !standalone

  return (
    <section className="pane pdf-pane" aria-label={$t('PDF プレビュー')} onKeyDown={e => { if (e.ctrlKey && e.key === 'f') { e.preventDefault(); setFinding(true) } }}>
      <div className="toolbar pdf-bar">
        {!standalone && <>
          <div className="split-btn">
            <button className={'recompile' + (compiling ? ' busy' : '')} title={$t('再コンパイル (Ctrl+Enter)')} onClick={() => compile()} disabled={compiling}>
              {compiling && <span className="spin" />}{compiling ? $t('コンパイル中') : $t('再コンパイル')}
            </button>
            <Dropdown className="recompile caret-btn" title={$t('コンパイルのオプション')} button={<ChevronDown size={16} />}>
              <Head>{$t('自動コンパイル')}</Head>
              <Item checked={settings.autoCompile} onClick={() => saveSettings({ autoCompile: true })}>{$t('オン')}</Item>
              <Item checked={!settings.autoCompile} onClick={() => saveSettings({ autoCompile: false })}>{$t('オフ')}</Item>
              <Sep /><Head>{$t('コンパイルモード')}</Head>
              <Item checked={!settings.draft} onClick={() => saveSettings({ draft: false })}>{$t('通常')}</Item>
              <Item checked={settings.draft} onClick={() => saveSettings({ draft: true })}>{$t('高速 [下書き]')}</Item>
              <Sep /><Head>{$t('エラー処理')}</Head>
              <Item checked={settings.stopOnFirstError} onClick={() => saveSettings({ stopOnFirstError: true })}>{$t('最初のエラーで停止')}</Item>
              <Item checked={!settings.stopOnFirstError} onClick={() => saveSettings({ stopOnFirstError: false })}>{$t('エラーがあってもコンパイルを試みる')}</Item>
              <Sep />
              <Item disabled={!compiling} onClick={stopCompile}>{$t('コンパイルを停止')}</Item>
              <Item disabled={compiling} onClick={() => compile({ scratch: true })}>{$t('最初から再コンパイル')}</Item>
            </Dropdown>
          </div>
          <button className={'icon-btn logs-btn' + (logs ? ' on' : '')} title={$t('ログと出力ファイル')} aria-label={$t('ログと出力ファイル')} onClick={() => set({ showLogs: !showLogs })}>
            <FileText size={17} />{(errors > 0 || warnings > 0) && <span className={'badge ' + (errors ? 'err' : 'warn')}>{errors || warnings}</span>}
          </button>
        </>}
        <button className="icon-btn" title={$t('PDF をダウンロード')} aria-label={$t('PDF をダウンロード')} disabled={!hasPdf} onClick={() => attempt(api.savePdf(id))}><Download size={17} /></button>
        <span className="flex" />
        {data && !logs && <>
          <span className="pager">
            <button className="icon-btn" title={$t('前のページ')} aria-label={$t('前のページ')} disabled={page.p <= 1} onClick={() => ctl.current?.page(page.p - 1)}><ArrowUp size={15} /></button>
            <button className="icon-btn" title={$t('次のページ')} aria-label={$t('次のページ')} disabled={page.p >= page.n} onClick={() => ctl.current?.page(page.p + 1)}><ArrowDown size={15} /></button>
            <input aria-label={$t('ページ番号')} value={pageText ?? page.p} onFocus={e => e.target.select()} onChange={e => setPageText(e.target.value)}
              onBlur={() => setPageText(null)} onKeyDown={e => { if (e.key === 'Enter') { ctl.current?.page(+(pageText ?? page.p)); e.currentTarget.blur() } }} /> / {page.n}
          </span>
          <button className="icon-btn" title={$t('縮小')} aria-label={$t('縮小')} onClick={() => ctl.current?.step(-1)}><Minus size={15} /></button>
          <button className="icon-btn" title={$t('拡大')} aria-label={$t('拡大')} onClick={() => ctl.current?.step(1)}><Plus size={15} /></button>
          <Dropdown className="zoom-btn" align="right" title={$t('ズーム')} button={<>{Math.round(zoom.n * 100)}% <ChevronDown size={14} /></>}>
            <Item checked={zoom.preset === 'page-width'} onClick={() => ctl.current?.setScale('page-width')}>{$t('幅に合わせる')}</Item>
            <Item checked={zoom.preset === 'page-height'} onClick={() => ctl.current?.setScale('page-height')}>{$t('高さに合わせる')}</Item>
            <Item checked={zoom.preset === 'page-fit'} onClick={() => ctl.current?.setScale('page-fit')}>{$t('ページ全体')}</Item>
            <Sep />
            {PRESETS.map(z => <Item key={z} checked={zoom.preset === String(z)} onClick={() => ctl.current?.setScale(String(z))}>{z * 100}%</Item>)}
            <Sep />
            <Item icon={<Presentation size={15} />} onClick={() => ctl.current?.present()}>{$t('プレゼンテーションモード')}</Item>
            <Item icon={<Search size={15} />} hint="Ctrl+F" onClick={() => setFinding(true)}>{$t('PDF 内を検索')}</Item>
            <Item icon={<Moon size={15} />} checked={settings.pdfDarkInvert} onClick={() => saveSettings({ pdfDarkInvert: !settings.pdfDarkInvert })}>{$t('PDF を暗色で表示')}</Item>
            {!standalone && layout !== 'detached' && <Item icon={<ExternalLink size={15} />} onClick={() => { set({ layout: 'detached' }); void api.openPdfWindow(id) }}>{$t('別ウィンドウで表示')}</Item>}
          </Dropdown>
        </>}
      </div>
      <div className={'pane-body' + (settings.pdfDarkInvert ? ' pdf-dark' : '')}>
        {finding && <div className="pdf-find"><Search size={14} />
          <input autoFocus aria-label={$t('PDF 内を検索')} placeholder={$t('PDF 内を検索')} value={q} onChange={e => { setQ(e.target.value); ctl.current?.find(e.target.value, false, false) }}
            onKeyDown={e => { if (e.key === 'Enter') ctl.current?.find(q, true, e.shiftKey); if (e.key === 'Escape') { setFinding(false); ctl.current?.find('', false, false) } }} />
          <button className="icon-btn" aria-label={$t('前を検索')} onClick={() => ctl.current?.find(q, true, true)}><ArrowUp size={14} /></button>
          <button className="icon-btn" aria-label={$t('次を検索')} onClick={() => ctl.current?.find(q, true, false)}><ArrowDown size={14} /></button>
          <button className="icon-btn" aria-label={$t('閉じる')} onClick={() => { setFinding(false); ctl.current?.find('', false, false) }}><X size={14} /></button>
        </div>}
        <PdfView data={data} zoomRef={ctl} onPage={onPage} onScale={onScale} onInverse={(p, x, y) => void attempt(api.inverse(id, p, x, y))} />
        {!data && !logs && <div className="pdf-empty">{compiling ? <><span className="spin big" />{$t('コンパイルしています…')}</> : $t('PDF はまだありません。「再コンパイル」を押してください。')}</div>}
        {logs && <Logs />}
      </div>
    </section>
  )
}

/** PDF からのジャンプ(別ウィンドウからも届く)をエディタへ反映 */
export function useSourceJump() {
  useEffect(() => bridge.on('source-goto', async (e: { id: string; pos: SourcePos }) => {
    if (e.id !== get().project?.id) return
    set({ history: false })
    if (get().layout === 'pdf') set({ layout: 'both' })
    if (!get().index.files.includes(e.pos.file)) return
    await editor.open(e.pos.file)
    editor.goto(e.pos.line, e.pos.column)
  }), [])
}
