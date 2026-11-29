import { api } from './api'
import { editor } from './cm/editor'
import { clearImageCache } from './cm/visual'
import { get, initialProjectState, patchProject, refreshTree, set } from './store'
import { attempt, confirm, toast } from './ui'
import { $t } from './i18n'

let autoTimer: ReturnType<typeof setTimeout> | undefined
let queued = false

export async function compile(opts: { scratch?: boolean } = {}): Promise<void> {
  const { project: p, settings: s } = get()
  if (!p) return
  if (get().compiling) { queued = true; return }
  clearTimeout(autoTimer)
  set({ compiling: true })
  try {
    await editor.flush()
    if (opts.scratch) await api.cleanBuild(p.id)
    const result = await api.compile(p.id, { draft: s.draft, stopOnFirstError: s.stopOnFirstError })
    if (get().project?.id !== p.id) return
    if (result.status === 'needs-trust') {
      set({ compiling: false })
      const ok = await confirm($t('latexmkrc の実行を許可しますか?'),
        $t('このプロジェクトには latexmkrc が含まれています。latexmkrc は任意のプログラムを実行できるため、信頼できるプロジェクトの場合のみ許可してください。'), { ok: $t('信頼して続行') })
      if (ok) { await patchProject({ trustRc: true }); queued = true }
      return
    }
    if (result.status === 'stopped') { toast($t('コンパイルを停止しました')); return }
    set({ result, hasPdf: result.hasPdf, showLogs: !result.hasPdf })
    if (result.hasPdf) set({ pdfVersion: get().pdfVersion + 1 })
    editor.showProblems()
  } catch (e) {
    toast((e as Error).message, 'error')
  } finally {
    if (get().project?.id === p.id) {
      set({ compiling: false })
      if (queued) { queued = false; void compile() }
    }
  }
}
export async function stopCompile() {
  queued = false
  const p = get().project
  if (p) await attempt(api.stopCompile(p.id))
}
editor.compile = () => void compile()
editor.onEdit = () => {
  if (!get().settings.autoCompile) return
  clearTimeout(autoTimer)
  autoTimer = setTimeout(() => void compile(), 2000)
}
export async function syncToPdf() {
  const { project: p, doc } = get()
  if (!p || doc?.kind !== 'text') return
  const c = editor.cursor()
  const n = await attempt(api.forward(p.id, { file: doc.path, line: c.line, column: c.column }))
  if (n === 0) toast($t('PDF 上の対応する位置が見つかりません。先にコンパイルしてください。'))
}
editor.syncToPdf = () => void syncToPdf()

export async function openProject(id: string) {
  const p = await attempt(api.getProject(id))
  if (!p) { location.hash = ''; return }
  editor.reset()
  clearImageCache()
  queued = false
  set({ ...initialProjectState, project: p })
  await refreshTree()
  const [pdf, terms] = await Promise.all([api.readPdf(id), api.termList(id)])
  if (get().project?.id !== id) return
  set({ terminal: terms.length > 0, hasPdf: !!pdf, pdfVersion: get().pdfVersion + 1 })
  const files = get().index.files
  const first = [p.openFile, p.mainDoc, files.find(f => /\.tex$/i.test(f)), files[0]].find(f => f && files.includes(f))
  if (first) await editor.open(first)
  void compile()
}
export async function closeProject() {
  const p = get().project
  if (!p) return
  clearTimeout(autoTimer)
  await editor.flush()
  await stopCompile()
  editor.reset()
  set({ ...initialProjectState })
  await attempt(api.closeProject(p.id))
}
