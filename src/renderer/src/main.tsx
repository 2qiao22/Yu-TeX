import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import 'katex/dist/katex.min.css'
import 'pdfjs-dist/web/pdf_viewer.css'
import './style.css'
import { api, bridge } from './api'
import { closeProject, openProject } from './actions'
import { editor } from './cm/editor'
import { Dashboard } from './Dashboard'
import { EditorPage } from './EditorPage'
import { PdfPane } from './PdfPane'
import { get, refreshTree, set, useStore } from './store'
import { UiHost } from './ui'
import { $t, lang } from './i18n'

const route = () => location.hash.replace(/^#\/?/, '').split('/')

function App() {
  const [r, setR] = useState(route)
  const settings = useStore(s => s.settings)
  const project = useStore(s => s.project)
  const [page, id] = r
  useEffect(() => {
    const h = () => setR(route())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  useEffect(() => {
    if (page === 'project') { void openProject(id); return () => void closeProject() }
    if (page === 'pdf') {
      void (async () => {
        const p = (await api.listProjects()).find(p => p.id === id)
        if (p) set({ project: p, hasPdf: true })
      })()
    }
  }, [page, id])
  useEffect(() => { bridge.setTitle(page === 'pdf' ? `${project?.name ?? ''} - PDF` : project ? `${project.name} - Yu-TeX` : 'Yu-TeX') }, [project?.name, page])
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => { document.documentElement.dataset.theme = settings.overallTheme === 'system' ? (mq.matches ? 'dark' : 'light') : settings.overallTheme }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings.overallTheme])
  return (
    <>
      {page === 'project' ? (project ? <EditorPage key={project.id} /> : <div className="loading">{$t('読み込み中…')}</div>)
        : page === 'pdf' ? (project && <div className="pdf-window"><PdfPane standalone /></div>)
          : <Dashboard />}
      <UiHost />
    </>
  )
}

void api.getSettings().then(settings => {
  set({ settings })
  bridge.on('settings', async s => {
    // 言語の変更は、保存してから画面全体を作り直して反映する
    if (s.language !== lang) { await editor.flush(); location.reload(); return }
    set({ settings: s })
    editor.applySettings(s)
  })
  bridge.on('fs-change', ({ id }: { id: string }) => {
    if (get().project?.id !== id || route()[0] !== 'project') return
    void refreshTree()
    void editor.reloadExternal()
  })
  bridge.on('flush', async () => { await editor.flush(); bridge.flushed() })
  document.documentElement.lang = lang
  // ファイルを画面外の場所へ落としたときに Chromium がページ遷移するのを防ぐ
  for (const ev of ['dragover', 'drop']) window.addEventListener(ev, e => e.preventDefault())
  createRoot(document.getElementById('root')!).render(<App />)
})
