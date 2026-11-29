import { BrowserWindow, Menu, MenuItem, shell } from 'electron'
import path from 'node:path'
import { getSettings } from './store'
import { $t } from './i18n'

const base = process.env.ELECTRON_RENDERER_URL ?? 'app://local/index.html'
const isDark = () => getSettings().overallTheme === 'dark'

function create(hash: string, opts: Electron.BrowserWindowConstructorOptions): BrowserWindow {
  const w = new BrowserWindow({
    show: false,
    autoHideMenuBar: true,
    backgroundColor: isDark() ? '#1b222c' : '#ffffff',
    ...opts,
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: getSettings().spellCheck }
  })
  w.once('ready-to-show', () => w.show())
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  w.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(base.split('#')[0])) e.preventDefault()
  })
  w.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return
    if (i.key === 'F12') w.webContents.toggleDevTools()
    if (i.key === 'F11') w.setFullScreen(!w.isFullScreen())
    // Ctrl+R によるページ再読み込みで編集状態が消えるのを防ぐ
    if (i.control && i.key.toLowerCase() === 'r') e.preventDefault()
  })
  w.webContents.on('context-menu', (_e, p) => {
    const menu = new Menu()
    const add = (o: Electron.MenuItemConstructorOptions) => menu.append(new MenuItem(o))
    if (p.misspelledWord) {
      for (const s of p.dictionarySuggestions.slice(0, 6)) add({ label: s, click: () => w.webContents.replaceMisspelling(s) })
      add({ label: $t('辞書に追加'), click: () => w.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) })
      add({ type: 'separator' })
    }
    if (p.isEditable) {
      add({ role: 'cut', label: $t('切り取り') })
      add({ role: 'copy', label: $t('コピー') })
      add({ role: 'paste', label: $t('貼り付け') })
      add({ role: 'selectAll', label: $t('すべて選択') })
    } else if (p.selectionText) add({ role: 'copy', label: $t('コピー') })
    if (menu.items.length) menu.popup({ window: w })
  })
  w.loadURL(base + hash)
  return w
}

export function openMain() {
  return create('', { width: 1480, height: 920, minWidth: 760, minHeight: 480, title: 'Yu-TeX' })
}
const pdfWindows = new Map<string, BrowserWindow>()
export function openPdfWindow(id: string, name: string) {
  const cur = pdfWindows.get(id)
  if (cur && !cur.isDestroyed()) return cur.focus()
  const w = create('#/pdf/' + id, { width: 900, height: 1000, title: name + ' - PDF' })
  pdfWindows.set(id, w)
  w.on('closed', () => {
    pdfWindows.delete(id)
    BrowserWindow.getAllWindows().forEach(o => o.webContents.send('pdf-window-closed', { id }))
  })
}
