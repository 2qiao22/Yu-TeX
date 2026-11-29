import { BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { IPty } from 'node-pty'
import type { Project, TermInfo, TermShell } from '../shared/types'
import { terminalEnv } from './compile'
import { $t } from './i18n'

interface Session extends TermInfo { pty: IPty; buffer: string; total: number }
const sessions = new Map<string, Session>()
const KEEP = 300_000

interface ShellDef extends TermShell { file: string; args: string[]; env?: Record<string, string> }
let cache: ShellDef[] | undefined
function shellDefs(): ShellDef[] {
  if (cache) return cache
  const onPath = (n: string) => (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter).map(d => path.join(d, n)).find(f => fs.existsSync(f))
  const first = (...fsList: (string | undefined)[]) => fsList.find(f => f && fs.existsSync(f))
  const out: ShellDef[] = []
  const add = (id: string, label: string, file: string | undefined, args: string[], env?: Record<string, string>) => { if (file) out.push({ id, label, file, args, env }) }
  if (process.platform === 'win32') {
    const sys = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
    add('pwsh', 'PowerShell 7', first('C:\\Program Files\\PowerShell\\7\\pwsh.exe', onPath('pwsh.exe')), ['-NoLogo'])
    add('powershell', 'Windows PowerShell', first(path.join(sys, 'WindowsPowerShell\\v1.0\\powershell.exe')), ['-NoLogo'])
    add('cmd', 'Command Prompt', first(path.join(sys, 'cmd.exe')), [])
    add('bash', 'Git Bash', first('C:\\Program Files\\Git\\bin\\bash.exe', path.join(process.env.LOCALAPPDATA ?? '', 'Programs\\Git\\bin\\bash.exe')), ['--login', '-i'], { CHERE_INVOKING: '1' })
    add('wsl', 'WSL', hasWsl() ? first(path.join(sys, 'wsl.exe')) : undefined, [])
  } else {
    add('sh', path.basename(process.env.SHELL ?? 'sh'), process.env.SHELL ?? '/bin/sh', ['-l'])
  }
  return (cache = out)
}
// wsl.exe 自体は未導入の PC にも存在するため、ディストリビューションの有無で判断する
const hasWsl = () => {
  const d = path.join(process.env.LOCALAPPDATA ?? '', 'Packages')
  try { return fs.readdirSync(d).some(n => /CanonicalGroup|Debian|SUSE|KaliLinux|WhitewaterFoundry/i.test(n)) } catch { return false }
}
export const shells = (): TermShell[] => shellDefs().map(({ id, label }) => ({ id, label }))

const send = (event: string, data: unknown) => BrowserWindow.getAllWindows().forEach(w => w.webContents.send(event, data))
const info = ({ id, projectId, title }: Session): TermInfo => ({ id, projectId, title })
export const list = (projectId: string) => [...sessions.values()].filter(s => s.projectId === projectId).map(info)

export async function create(p: Project, shellId: string, cols: number, rows: number): Promise<TermInfo> {
  const defs = shellDefs()
  const def = defs.find(d => d.id === shellId) ?? defs[0]
  let pty: IPty
  try {
    const { spawn } = await import('node-pty')
    pty = spawn(def.file, def.args, { name: 'xterm-256color', cols: clamp(cols, 80), rows: clamp(rows, 24), cwd: p.path, env: { ...terminalEnv(), ...def.env } as Record<string, string> })
  } catch (e) {
    throw new Error($t('ターミナルを開始できません: {0}', (e as Error).message))
  }
  const s: Session = { id: randomUUID(), projectId: p.id, title: def.label, pty, buffer: '', total: 0 }
  sessions.set(s.id, s)
  pty.onData(data => {
    s.total += data.length
    s.buffer = (s.buffer + data).slice(-KEEP)
    send('term-data', { id: s.id, data, total: s.total })
  })
  pty.onExit(() => {
    if (sessions.delete(s.id)) send('term-exit', { id: s.id })
  })
  return info(s)
}
const clamp = (n: number, d: number) => (Number.isInteger(n) && n > 1 && n < 1000 ? n : d)
const find = (id: string) => {
  const s = sessions.get(id)
  if (!s) throw new Error($t('ターミナルが見つかりません'))
  return s
}
/** これまでの出力を返す。total より前に届いた term-data は重複なので画面側で捨てる */
export const attach = (id: string) => ({ data: find(id).buffer, total: find(id).total })
export const write = (id: string, data: string) => { sessions.get(id)?.pty.write(data) }
export const resize = (id: string, cols: number, rows: number) => {
  try { sessions.get(id)?.pty.resize(clamp(cols, 80), clamp(rows, 24)) } catch { /* 終了直後のリサイズは無視 */ }
}
export function kill(id: string) {
  const s = sessions.get(id)
  if (!s) return
  sessions.delete(id)
  send('term-exit', { id })
  try { s.pty.kill() } catch { /* 既に終了 */ }
}
export const killProject = (projectId: string) => list(projectId).forEach(s => kill(s.id))
export const killAll = () => [...sessions.values()].forEach(s => { try { s.pty.kill() } catch { /* 既に終了 */ } })
