import { app, BrowserWindow, dialog, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import type { CompileOptions, CompileResult, Compiler, Project, Settings, SourcePos } from '../shared/types'
import * as C from './compile'
import * as F from './files'
import * as H from './history'
import * as T from './terminal'
import { projectIndex, search } from './indexer'
import { allProjects, getProject, getSettings, patchProject, removeProject, saveProjects, setSettings } from './store'
import { TEMPLATES } from './templates'
import { openPdfWindow } from './windows'
import { $t } from './i18n'

const broadcast = (event: string, data: unknown) => BrowserWindow.getAllWindows().forEach(w => w.webContents.send(event, data))
const win = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]

/* ---- フォルダ監視 ---- */
const watchers = new Map<string, fs.FSWatcher>()
function watch(p: Project) {
  if (watchers.has(p.id) || !fs.existsSync(p.path)) return
  let timer: NodeJS.Timeout | undefined
  const w = fs.watch(p.path, { recursive: true }, (_e, f) => {
    if (f && F.isHidden(String(f).split(/[\\/]/)[0])) return
    clearTimeout(timer)
    timer = setTimeout(() => broadcast('fs-change', { id: p.id }), 250)
  })
  w.on('error', () => unwatch(p.id))
  watchers.set(p.id, w)
}
function unwatch(id: string) {
  watchers.get(id)?.close()
  watchers.delete(id)
}

/* ---- プロジェクト登録 ---- */
export function detectCompiler(text: string): Compiler {
  const magic = /^%\s*!\s*TeX\s+(?:TS-)?program\s*=\s*(\w+)/im.exec(text)?.[1].toLowerCase()
  if (magic && ['pdflatex', 'latex', 'xelatex', 'lualatex', 'uplatex', 'platex'].includes(magic)) return magic as Compiler
  const m = /^[^%\n]*\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]+)\}/m.exec(text)
  const opt = m?.[1] ?? '', cls = m?.[2] ?? ''
  if (/\buplatex\b/.test(opt) || /^u[jt](article|report|book)$/.test(cls)) return 'uplatex'
  if (/\bplatex\b/.test(opt) || /^([jt](article|report|book)|js(article|report|book))$/.test(cls)) return /lualatex/.test(opt) ? 'lualatex' : 'platex'
  if (/^lt[jt]/.test(cls) || /luatexja|\\directlua/.test(text) || (/^(jlreq|bxjs)/.test(cls) && !/xelatex|pdflatex/.test(opt))) return 'lualatex'
  if (/xeCJK|zxjatype/.test(text)) return 'xelatex'
  if (/\{fontspec\}|unicode-math/.test(text)) return 'lualatex'
  return 'pdflatex'
}
function register(dir: string, name: string, managed: boolean, compiler?: Compiler): Project {
  const mainDoc = F.findMain(dir)
  const p: Project = {
    id: randomUUID(), name, path: dir, managed, state: 'active', updated: Date.now(), mainDoc,
    compiler: compiler ?? (mainDoc ? detectCompiler(F.readText(path.join(dir, mainDoc)).text) : 'pdflatex'),
    shellEscape: false, trustRc: false
  }
  allProjects().push(p)
  saveProjects()
  H.snapshot(p)
  return p
}
const folderName = (name: string) => name.replace(/[<>:"|?*\\/]/g, '_').replace(/^[. ]+|[. ]+$/g, '') || 'project'
function newDir(name: string): string {
  const d = F.unique(path.join(getSettings().projectsRoot, folderName(name)))
  fs.mkdirSync(d, { recursive: true })
  return d
}
async function importZip(file: string): Promise<Project> {
  const zip = await JSZip.loadAsync(fs.readFileSync(file), { decodeFileName: b => F.decode(b as Uint8Array).text })
  let entries = Object.values(zip.files).filter(e => !e.dir && !e.name.split(/[\\/]/).some(s => F.isHidden(s)))
  // 全ファイルが単一フォルダ内にある zip はそのフォルダを剥がす
  const top = entries[0]?.name.split('/')[0]
  const strip = entries.length > 0 && entries.every(e => e.name.startsWith(top + '/')) ? top.length + 1 : 0
  const name = path.basename(file).replace(/\.zip$/i, '')
  const dir = newDir(name)
  try {
    for (const e of entries) {
      const abs = F.safe(dir, e.name.slice(strip))
      fs.mkdirSync(path.dirname(abs), { recursive: true })
      fs.writeFileSync(abs, await e.async('nodebuffer'))
    }
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true })
    throw e
  }
  return register(dir, name, true)
}
function copyInto(src: string, destDir: string) {
  const dest = F.unique(path.join(destDir, path.basename(src)))
  fs.cpSync(src, dest, { recursive: true, filter: s => !F.isHidden(path.basename(s)) })
  return dest
}
const touch = (id: string) => { getProject(id).updated = Date.now() }
const abs = (id: string, rel: string) => F.safe(getProject(id).path, rel)

export const handlers = {
  /* 設定 */
  getSettings: async () => getSettings(),
  setSettings: async (patch: Partial<Settings>) => {
    const s = setSettings(patch)
    if ('spellCheck' in patch || 'spellLanguage' in patch) applySpell()
    broadcast('settings', s)
    return s
  },
  pickFolder: async () => (await dialog.showOpenDialog(win(), { properties: ['openDirectory', 'createDirectory'] })).filePaths[0] ?? null,
  texInfo: async () => ({ bin: C.texBin(), ok: !!C.texBin() && fs.existsSync(path.join(C.texBin(), process.platform === 'win32' ? 'latexmk.exe' : 'latexmk')), version: app.getVersion() }),

  /* プロジェクト */
  listProjects: async () => {
    const known = new Set(allProjects().map(p => path.resolve(p.path).toLowerCase()))
    const root = getSettings().projectsRoot
    // 保存フォルダに直接置かれたフォルダも自動で一覧に載せる
    if (fs.existsSync(root))
      for (const e of fs.readdirSync(root, { withFileTypes: true }))
        if (e.isDirectory() && !e.name.startsWith('.') && !known.has(path.resolve(root, e.name).toLowerCase())) {
          const d = path.join(root, e.name)
          if (F.findMain(d)) register(d, e.name, true)
        }
    return allProjects().map(p => ({ ...p, missing: !fs.existsSync(p.path) }))
  },
  getProject: async (id: string) => {
    const p = getProject(id)
    if (!fs.existsSync(p.path)) throw new Error($t('フォルダが見つかりません: {0}', p.path))
    watch(p)
    return p
  },
  closeProject: async (id: string) => {
    unwatch(id)
    T.killProject(id)
    H.snapshot(getProject(id))
    saveProjects()
  },
  createProject: async (name: string, template: string) => {
    const t = TEMPLATES.find(t => t.id === template) ?? TEMPLATES[0]
    name = name.trim() || $t('無題のプロジェクト')
    const dir = newDir(name)
    for (const [f, c] of Object.entries(t.files(name.replace(/[\\{}%#$&_^~]/g, ' ')))) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
      fs.writeFileSync(path.join(dir, f), c)
    }
    return register(dir, name, true, t.compiler)
  },
  importZip: async (file?: string) => {
    file ??= (await dialog.showOpenDialog(win(), { filters: [{ name: 'ZIP', extensions: ['zip'] }], properties: ['openFile'] })).filePaths[0]
    return file ? importZip(file) : null
  },
  openFolder: async () => {
    const d = (await dialog.showOpenDialog(win(), { properties: ['openDirectory'] })).filePaths[0]
    if (!d) return null
    return allProjects().find(p => path.resolve(p.path).toLowerCase() === path.resolve(d).toLowerCase()) ?? register(d, path.basename(d), false)
  },
  copyProject: async (id: string, name: string) => {
    const p = getProject(id)
    const dir = newDir(name)
    for (const e of fs.readdirSync(p.path)) if (!F.isHidden(e)) fs.cpSync(path.join(p.path, e), path.join(dir, e), { recursive: true })
    return register(dir, name, true, p.compiler)
  },
  renameProject: async (id: string, name: string) => {
    const p = getProject(id)
    name = name.trim()
    if (!name) throw new Error($t('名前を入力してください'))
    if (p.managed) {
      const target = path.join(path.dirname(p.path), folderName(name))
      const watched = watchers.has(id)
      if (path.resolve(target).toLowerCase() !== path.resolve(p.path).toLowerCase()) {
        await C.stop(id)
        unwatch(id)
        // シェルが作業フォルダを掴んでいると Windows では改名できない
        if (T.list(id).length) {
          T.killProject(id)
          await new Promise(r => setTimeout(r, 400))
        }
        // フォルダ名の変更に失敗しても(他アプリが使用中など)表示名だけは変える
        try {
          const u = F.unique(target)
          fs.renameSync(p.path, u)
          p.path = u
        } catch { /* 表示名のみ変更 */ }
        if (watched) watch(p)
      }
    }
    return patchProject(id, { name })
  },
  patchProject: async (id: string, patch: Partial<Pick<Project, 'state' | 'mainDoc' | 'compiler' | 'shellEscape' | 'trustRc' | 'openFile'>>) => {
    const { state, mainDoc, compiler, shellEscape, trustRc, openFile } = patch
    const defined = Object.fromEntries(Object.entries({ state, mainDoc, compiler, shellEscape, trustRc, openFile }).filter(([, v]) => v !== undefined))
    return patchProject(id, defined)
  },
  /** 完全削除。アプリ管理下のフォルダは OS のごみ箱へ、外部フォルダは一覧から外すだけ */
  deleteProject: async (id: string) => {
    const p = getProject(id)
    await C.stop(id)
    unwatch(id)
    T.killProject(id)
    if (p.managed && fs.existsSync(p.path)) await shell.trashItem(path.normalize(p.path))
    H.remove(p)
    removeProject(id)
  },
  exportZip: async (id: string) => {
    const p = getProject(id)
    const r = await dialog.showSaveDialog(win(), { defaultPath: path.join(app.getPath('downloads'), folderName(p.name) + '.zip') })
    if (!r.filePath) return false
    const zip = new JSZip()
    for (const f of F.flat(p.path)) zip.file(f, fs.readFileSync(path.join(p.path, f)))
    fs.writeFileSync(r.filePath, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
    return true
  },
  reveal: async (id: string, rel = '') => {
    const t = abs(id, rel)
    if (rel) shell.showItemInFolder(t)
    else await shell.openPath(t)
  },

  /* ファイル */
  tree: async (id: string) => F.tree(getProject(id).path),
  index: async (id: string) => projectIndex(getProject(id).path),
  readFile: async (id: string, rel: string) => {
    const buf = fs.readFileSync(abs(id, rel))
    if (buf.length > 10e6 || buf.subarray(0, 8000).includes(0)) return { binary: true as const, size: buf.length }
    const d = F.decode(buf)
    return { binary: false as const, text: d.text.replace(/\r\n?/g, '\n'), encoding: d.encoding, crlf: d.text.includes('\r\n') }
  },
  readBinary: async (id: string, rel: string) => new Uint8Array(fs.readFileSync(abs(id, rel))),
  writeFile: async (id: string, rel: string, text: string, crlf: boolean) => {
    const f = abs(id, rel)
    // 開いている間に外部で削除されたファイルを勝手に復活させない
    if (!fs.existsSync(f)) return false
    fs.writeFileSync(f, crlf ? text.replace(/\n/g, '\r\n') : text)
    touch(id)
    return true
  },
  createFile: async (id: string, dir: string, name: string, content = '') => {
    const rel = path.posix.join(dir, F.checkRel(name))
    const f = abs(id, rel)
    if (fs.existsSync(f)) throw new Error($t('同じ名前のファイルが既にあります'))
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, content)
    touch(id)
    return rel
  },
  createFolder: async (id: string, dir: string, name: string) => {
    const rel = path.posix.join(dir, F.checkRel(name))
    if (fs.existsSync(abs(id, rel))) throw new Error($t('同じ名前のフォルダが既にあります'))
    fs.mkdirSync(abs(id, rel), { recursive: true })
    return rel
  },
  /** 名前変更・移動 */
  move: async (id: string, from: string, to: string) => {
    const p = getProject(id)
    to = F.checkRel(to)
    if (from === to) return to
    if ((to + '/').startsWith(from + '/')) throw new Error($t('フォルダを自分自身の中へは移動できません'))
    const a = abs(id, from), b = abs(id, to)
    if (fs.existsSync(b) && a.toLowerCase() !== b.toLowerCase()) throw new Error($t('「{0}」は既に存在します', to))
    fs.renameSync(a, b)
    const moved = (f?: string) => f && (f === from ? to : f.startsWith(from + '/') ? to + f.slice(from.length) : f)
    patchProject(id, { mainDoc: moved(p.mainDoc) ?? '', openFile: moved(p.openFile) })
    touch(id)
    return to
  },
  remove: async (id: string, rels: string[]) => {
    const p = getProject(id)
    H.snapshot(p)
    for (const r of rels) {
      const f = abs(id, r)
      if (path.resolve(f) === path.resolve(p.path)) throw new Error($t('不正なパスです'))
      if (fs.existsSync(f)) await shell.trashItem(path.normalize(f))
    }
    touch(id)
  },
  upload: async (id: string, dir: string, files: string[]) => {
    const p = getProject(id)
    const dest = abs(id, dir)
    const out = files.map(f => path.relative(p.path, copyInto(f, dest)).replace(/\\/g, '/'))
    touch(id)
    return out
  },
  pickUpload: async (id: string, dir: string, images = false) => {
    const r = await dialog.showOpenDialog(win(), {
      properties: ['openFile', 'multiSelections'],
      filters: images ? [{ name: $t('画像'), extensions: ['png', 'jpg', 'jpeg', 'pdf', 'eps', 'svg'] }] : []
    })
    return r.canceled ? [] : handlers.upload(id, dir, r.filePaths)
  },
  saveBinary: async (id: string, rel: string, data: Uint8Array) => {
    const f = F.unique(abs(id, F.checkRel(rel)))
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, data)
    return path.relative(getProject(id).path, f).replace(/\\/g, '/')
  },
  downloadFile: async (id: string, rel: string) => {
    const r = await dialog.showSaveDialog(win(), { defaultPath: path.join(app.getPath('downloads'), path.basename(rel)) })
    if (r.filePath) fs.copyFileSync(abs(id, rel), r.filePath)
  },
  search: async (id: string, q: string, o: { caseSensitive: boolean; regexp: boolean; wholeWord: boolean }) => search(getProject(id).path, q, o),

  /* コンパイル */
  compile: async (id: string, o: CompileOptions): Promise<CompileResult> => {
    const p = getProject(id)
    H.snapshot(p)
    const r = await C.compile(p, o)
    if (r.hasPdf) broadcast('pdf-updated', { id })
    return r
  },
  stopCompile: async (id: string) => C.stop(id),
  cleanBuild: async (id: string) => C.clean(getProject(id)),
  readPdf: async (id: string) => {
    const f = path.join(C.buildDir(getProject(id)), 'output.pdf')
    return fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : null
  },
  savePdf: async (id: string) => {
    const p = getProject(id)
    const r = await dialog.showSaveDialog(win(), { defaultPath: path.join(app.getPath('downloads'), folderName(p.name) + '.pdf') })
    if (r.filePath) fs.copyFileSync(path.join(C.buildDir(p), 'output.pdf'), r.filePath)
  },
  saveOutput: async (id: string, name: string) => {
    const f = F.safe(C.buildDir(getProject(id)), name)
    const r = await dialog.showSaveDialog(win(), { defaultPath: path.join(app.getPath('downloads'), path.basename(name)) })
    if (r.filePath) fs.copyFileSync(f, r.filePath)
  },
  forward: async (id: string, pos: SourcePos) => {
    const boxes = await C.forward(getProject(id), pos)
    broadcast('pdf-goto', { id, boxes })
    return boxes.length
  },
  inverse: async (id: string, page: number, x: number, y: number) => {
    const pos = await C.inverse(getProject(id), page, x, y)
    if (pos) broadcast('source-goto', { id, pos })
    return pos
  },
  openPdfWindow: async (id: string) => openPdfWindow(id, getProject(id).name),
  wordCount: async (id: string) => C.wordCount(getProject(id)),
  lint: async (id: string, rel: string, text: string) => C.lint(text, path.dirname(abs(id, rel))),

  /* ターミナル */
  termShells: async () => T.shells(),
  termList: async (id: string) => T.list(id),
  termCreate: async (id: string, shell: string, cols: number, rows: number) => T.create(getProject(id), shell, cols, rows),
  termAttach: async (term: string) => T.attach(term),
  termWrite: async (term: string, data: string) => T.write(term, data),
  termResize: async (term: string, cols: number, rows: number) => T.resize(term, cols, rows),
  termKill: async (term: string) => T.kill(term),

  /* 履歴 */
  historyList: async (id: string) => { H.snapshot(getProject(id)); return H.list(getProject(id)) },
  historyFiles: async (id: string, v: string) => H.filesAt(getProject(id), v),
  historyDiff: async (id: string, v: string, f: string) => H.diff(getProject(id), v, f),
  historyLabel: async (id: string, v: string, text: string) => H.label(getProject(id), v, text),
  historyRestoreFile: async (id: string, v: string, f: string) => H.restoreFile(getProject(id), v, f),
  historyRestoreAll: async (id: string, v: string) => H.restoreAll(getProject(id), v)
}
export type Api = typeof handlers

export function applySpell() {
  const s = getSettings()
  for (const w of BrowserWindow.getAllWindows()) {
    const ses = w.webContents.session
    ses.setSpellCheckerEnabled(s.spellCheck)
    if (s.spellCheck && process.platform !== 'darwin' && ses.availableSpellCheckerLanguages.includes(s.spellLanguage)) ses.setSpellCheckerLanguages([s.spellLanguage])
  }
}

export function shutdown() {
  C.killAll()
  T.killAll()
  for (const id of watchers.keys()) {
    try { H.snapshot(getProject(id)) } catch { /* 終了を妨げない */ }
    unwatch(id)
  }
  saveProjects()
}
