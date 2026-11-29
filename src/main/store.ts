import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { Project, Settings } from '../shared/types'
import { $t } from './i18n'

const dir = () => app.getPath('userData')
function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    // 壊れたファイルは上書きで失わないよう退避しておく
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.broken-${Date.now()}`)
    return fallback
  }
}
export function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
  fs.renameSync(tmp, file)
}

let settings: Settings | null = null
export function getSettings(): Settings {
  settings ??= {
    projectsRoot: path.join(app.getPath('documents'), 'Yu-TeX'),
    language: (app.getLocale?.() ?? 'ja').startsWith('ja') ? 'ja' : 'en',
    terminalShell: '',
    texPath: '',
    overallTheme: 'light',
    editorTheme: 'light',
    fontSize: 13,
    fontFamily: 'monaco',
    lineHeight: 'normal',
    keybindings: 'default',
    autoComplete: true,
    autoCloseBrackets: true,
    codeCheck: false,
    spellCheck: false,
    spellLanguage: 'en-US',
    equationPreview: true,
    autoCompile: false,
    draft: false,
    stopOnFirstError: false,
    pdfDarkInvert: false,
    ...readJson<Partial<Settings>>(path.join(dir(), 'settings.json'), {})
  }
  return settings
}
export function setSettings(patch: Partial<Settings>): Settings {
  settings = { ...getSettings(), ...patch }
  writeJson(path.join(dir(), 'settings.json'), settings)
  return settings
}

let projects: Project[] | null = null
export function allProjects(): Project[] {
  return (projects ??= readJson<Project[]>(path.join(dir(), 'projects.json'), []))
}
export function saveProjects() {
  writeJson(path.join(dir(), 'projects.json'), allProjects())
}
export function removeProject(id: string) {
  projects = allProjects().filter(p => p.id !== id)
  saveProjects()
}
export function getProject(id: string): Project {
  const p = allProjects().find(p => p.id === id)
  if (!p) throw new Error($t('プロジェクトが見つかりません'))
  return p
}
export function patchProject(id: string, patch: Partial<Project>): Project {
  const p = getProject(id)
  Object.assign(p, patch)
  saveProjects()
  return p
}
