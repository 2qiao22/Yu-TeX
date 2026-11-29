import { app, BrowserWindow, ipcMain, Menu, net, protocol } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { applySpell, handlers, shutdown } from './api'
import { getSettings } from './store'
import { openMain } from './windows'

if (process.env.YUTEX_USER_DATA) app.setPath('userData', process.env.YUTEX_USER_DATA)

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

if (!app.requestSingleInstanceLock()) app.quit()
else {
  let main: BrowserWindow | undefined
  app.on('second-instance', () => {
    if (main?.isMinimized()) main.restore()
    main?.focus()
  })
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    const root = path.join(__dirname, '../renderer')
    const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' blob: data:; object-src 'none'; frame-src 'none'"
    protocol.handle('app', async req => {
      const f = path.resolve(root, '.' + decodeURIComponent(new URL(req.url).pathname))
      if (!f.startsWith(root + path.sep)) return new Response(null, { status: 403 })
      const res = await net.fetch(pathToFileURL(f).toString())
      const headers = new Headers(res.headers)
      headers.set('Content-Security-Policy', CSP)
      return new Response(res.body, { status: res.status, headers })
    })
    ipcMain.handle('api', async (_e, name: string, args: unknown[]) => {
      try {
        if (!Object.hasOwn(handlers, name)) throw new Error('unknown api: ' + name)
        return { ok: true, value: await (handlers as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args) }
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    })
    // 画面の初期化時に同期で必要(モジュール読み込み時に文言が決まるため)
    ipcMain.on('lang', e => { e.returnValue = getSettings().language })
    ipcMain.on('title', (e, t: string) => BrowserWindow.fromWebContents(e.sender)?.setTitle(t))
    main = openMain()
    applySpell()
    main.on('close', e => {
      // 未保存分を書き出してから閉じる
      const w = main!
      if (w.webContents.isDestroyed() || w.webContents.isCrashed()) return
      e.preventDefault()
      const t = setTimeout(() => w.destroy(), 3000)
      ipcMain.once('flushed', () => { clearTimeout(t); w.destroy() })
      w.webContents.send('flush', null)
    })
    main.on('closed', () => app.quit())
  })
  app.on('will-quit', shutdown)
  app.on('window-all-closed', () => app.quit())
}
