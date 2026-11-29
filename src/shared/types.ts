import type { Lang } from './i18n'

export type Compiler = 'pdflatex' | 'latex' | 'xelatex' | 'lualatex' | 'uplatex' | 'platex'
export const COMPILERS: { id: Compiler; label: string }[] = [
  { id: 'pdflatex', label: 'pdfLaTeX' },
  { id: 'latex', label: 'LaTeX' },
  { id: 'xelatex', label: 'XeLaTeX' },
  { id: 'lualatex', label: 'LuaLaTeX' },
  { id: 'uplatex', label: 'upLaTeX' },
  { id: 'platex', label: 'pLaTeX' }
]

export interface Project {
  id: string
  name: string
  path: string
  /** アプリの保存フォルダ内にあるプロジェクトか(false = 既存フォルダを開いたもの) */
  managed: boolean
  state: 'active' | 'archived' | 'trashed'
  updated: number
  mainDoc: string
  compiler: Compiler
  shellEscape: boolean
  trustRc: boolean
  openFile?: string
}
export interface TreeNode { name: string; path: string; dir: boolean; children?: TreeNode[] }
export interface LogEntry {
  level: 'error' | 'warning' | 'typesetting'
  message: string
  file?: string
  line?: number
  content: string
  hint?: string
}
export interface OutputFile { name: string; size: number }
export interface CompileOptions { draft: boolean; stopOnFirstError: boolean }
export interface CompileResult {
  status: 'success' | 'error' | 'stopped' | 'no-tex' | 'needs-trust' | 'no-main'
  hasPdf: boolean
  entries: LogEntry[]
  rawLog: string
  outputFiles: OutputFile[]
  ms: number
}
export interface PdfBox { page: number; h: number; v: number; W: number; H: number }
export interface SourcePos { file: string; line: number; column: number }
export interface ProjectIndex {
  labels: { key: string; file: string; line: number }[]
  cites: { key: string; type: string; title: string; author: string; year: string }[]
  commands: { name: string; args: number }[]
  environments: string[]
  files: string[]
}
export interface HistoryVersion {
  id: string
  time: number
  label?: string
  changed: { path: string; op: 'edited' | 'added' | 'removed' }[]
}
export interface SearchHit { file: string; line: number; col: number; len: number; text: string }
export interface WordCount {
  text: number; headers: number; captions: number; nHeaders: number; inline: number; display: number; raw: string
}
export interface LintItem { line: number; col: number; len: number; message: string; severity: 'warning' | 'error' }
export interface TermShell { id: string; label: string }
export interface TermInfo { id: string; projectId: string; title: string }
export interface Settings {
  language: Lang
  terminalShell: string
  projectsRoot: string
  texPath: string
  overallTheme: 'light' | 'dark' | 'system'
  editorTheme: string
  fontSize: number
  fontFamily: string
  lineHeight: 'compact' | 'normal' | 'wide'
  keybindings: 'default' | 'vim' | 'emacs'
  autoComplete: boolean
  autoCloseBrackets: boolean
  codeCheck: boolean
  spellCheck: boolean
  spellLanguage: string
  equationPreview: boolean
  autoCompile: boolean
  draft: boolean
  stopOnFirstError: boolean
  pdfDarkInvert: boolean
}
export const FONT_STACKS: Record<string, { label: string; css: string }> = {
  monaco: { label: 'Consolas / Monaco', css: "Consolas, Monaco, Menlo, 'BIZ UDGothic', monospace" },
  cascadia: { label: 'Cascadia Code', css: "'Cascadia Code', 'Cascadia Mono', Consolas, 'BIZ UDGothic', monospace" },
  udgothic: { label: 'BIZ UDゴシック', css: "'BIZ UDGothic', 'MS Gothic', monospace" },
  courier: { label: 'Courier New', css: "'Courier New', 'MS Gothic', monospace" }
}
