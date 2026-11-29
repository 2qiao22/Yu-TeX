import { spawn, execFile, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import type { CompileOptions, CompileResult, Compiler, LintItem, OutputFile, PdfBox, Project, SourcePos, TreeNode, WordCount } from '../shared/types'
import { BUILD_DIR, findMain, safe, tree } from './files'
import { parseBlg, parseLog, toRel } from './logparser'
import { getSettings, patchProject } from './store'
import { $t } from './i18n'

const WIN = process.platform === 'win32'
const sysPath = () => process.env.PATH ?? process.env.Path ?? ''

let cachedBin: string | undefined
export function texBin(): string {
  const custom = getSettings().texPath
  if (custom) return custom
  if (cachedBin) return cachedBin
  const latexmk = WIN ? 'latexmk.exe' : 'latexmk'
  for (const d of sysPath().split(path.delimiter)) if (d && fs.existsSync(path.join(d, latexmk))) return (cachedBin = d)
  // PATH に無い場合は TeX Live の標準インストール先を新しい年から探す
  for (const base of ['C:/texlive', 'D:/texlive', '/usr/local/texlive']) {
    try {
      for (const y of fs.readdirSync(base).filter(n => /^\d{4}$/.test(n)).sort().reverse())
        for (const sub of ['windows', 'win32', 'universal-darwin', 'x86_64-linux']) {
          const d = path.join(base, y, 'bin', sub)
          if (fs.existsSync(path.join(d, latexmk))) return (cachedBin = d)
        }
    } catch { /* 無ければ次 */ }
  }
  return ''
}
/** PATH に TeX Live を加えただけの環境変数 */
export function terminalEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  // Windows の環境変数は大文字小文字を区別しないので PATH を 1 つにまとめる
  for (const [k, v] of Object.entries(process.env)) if (k.toLowerCase() !== 'path') env[k] = v
  env.PATH = [texBin(), sysPath()].filter(Boolean).join(path.delimiter)
  delete env.ELECTRON_RUN_AS_NODE
  return env
}
function texEnv(): NodeJS.ProcessEnv {
  const env = terminalEnv()
  env.max_print_line = '10000'
  env.error_line = '254'
  env.half_error_line = '238'
  return env
}
const exe = (n: string) => path.join(texBin(), WIN ? n + '.exe' : n)

function run(cmd: string, args: string[], opts: { cwd: string; input?: string; timeout?: number }): Promise<Buffer> {
  return new Promise(resolve => {
    const c = execFile(exe(cmd), args,
      { cwd: opts.cwd, env: texEnv(), encoding: 'buffer', windowsHide: true, timeout: opts.timeout ?? 20000, maxBuffer: 32e6 },
      (_err, out) => resolve(out ?? Buffer.alloc(0)))
    c.stdin?.on('error', () => {})
    c.stdin?.end(opts.input ?? '')
  })
}

interface Job { child: ChildProcess; stopped: boolean; done: Promise<number> }
const jobs = new Map<string, Job>()
const lastFailed = new Set<string>()

function kill(c: ChildProcess) {
  if (!c.pid) return
  if (WIN) spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true }).on('error', () => c.kill())
  else c.kill('SIGKILL')
}
export async function stop(id: string) {
  const j = jobs.get(id)
  if (!j) return
  j.stopped = true
  kill(j.child)
  await j.done
}
export const killAll = () => jobs.forEach(j => kill(j.child))
export const buildDir = (p: Project) => path.join(p.path, BUILD_DIR)
export async function clean(p: Project) {
  await stop(p.id)
  fs.rmSync(buildDir(p), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  inputs.delete(p.id)
}

export function makeRc(compiler: Compiler, o: { draft: boolean; shellEscape: boolean; stop: boolean }): string {
  const flags = [
    '-synctex=1', '-interaction=nonstopmode', '-file-line-error',
    o.stop ? '-halt-on-error' : '', o.shellEscape ? '-shell-escape' : '' // 既定は TeX Live の制限付きシェル (安全なコマンドのみ)
  ].filter(Boolean).join(' ')
  const cmd = (b: string) => `'${b} ${flags} %O ${o.draft ? '%P' : '%S'}'`
  const rc = ['# Yu-TeX が自動生成', '$max_repeat = 6;']
  if (o.draft) rc.push(`$pre_tex_code = '\\PassOptionsToPackage{draft}{graphicx}\\PassOptionsToPackage{draft}{graphics}';`)
  if (compiler === 'pdflatex') rc.push('$pdf_mode = 1;', `$pdflatex = ${cmd('pdflatex')};`)
  else if (compiler === 'lualatex') rc.push('$pdf_mode = 4;', `$lualatex = ${cmd('lualatex')};`)
  else if (compiler === 'xelatex') rc.push('$pdf_mode = 5;', `$xelatex = ${cmd('xelatex -no-pdf')};`)
  else {
    rc.push('$pdf_mode = 3;', `$latex = ${cmd(compiler)};`, "$dvipdf = 'dvipdfmx %O -o %D %S';")
    if (compiler !== 'latex') {
      const u = compiler === 'uplatex'
      rc.push(`$bibtex = '${u ? 'upbibtex' : 'pbibtex'} %O %S';`, `$makeindex = '${u ? 'upmendex' : 'mendex'} %O -o %D %S';`)
    }
  }
  return rc.join('\n') + '\n'
}

export function findRc(root: string, cwd: string): string | undefined {
  for (const d of [cwd, root]) for (const n of ['latexmkrc', '.latexmkrc']) if (fs.existsSync(path.join(d, n))) return path.join(d, n)
}

export async function compile(p: Project, o: CompileOptions): Promise<CompileResult> {
  const t0 = Date.now()
  const empty = (status: CompileResult['status']): CompileResult => ({ status, hasPdf: false, entries: [], rawLog: '', outputFiles: [], ms: Date.now() - t0 })
  if (!texBin() || !fs.existsSync(exe('latexmk'))) return empty('no-tex')
  let main = p.mainDoc
  if (!main || !fs.existsSync(safe(p.path, main))) {
    main = findMain(p.path)
    if (!main) return empty('no-main')
    patchProject(p.id, { mainDoc: main })
  }
  const cwd = path.dirname(safe(p.path, main))
  // latexmkrc は任意の Perl コードなので、プロジェクトごとに許可を得てから読み込む
  const rc = findRc(p.path, cwd)
  if (rc && !p.trustRc) return empty('needs-trust')
  await stop(p.id)

  const out = buildDir(p)
  fs.mkdirSync(out, { recursive: true })
  // \include 用に、出力先にも同じフォルダ構造を作っておく
  const mirror = (ns: TreeNode[]) => ns.forEach(n => {
    if (!n.dir) return
    const r = path.relative(cwd, path.join(p.path, n.path))
    if (r && !r.startsWith('..')) fs.mkdirSync(path.join(out, r), { recursive: true })
    mirror(n.children!)
  })
  mirror(tree(p.path))
  fs.writeFileSync(path.join(out, 'yu-tex.rc'), makeRc(p.compiler, { draft: o.draft, shellEscape: p.shellEscape, stop: o.stopOnFirstError }))
  const rel = (f: string) => path.relative(cwd, f).replace(/\\/g, '/')
  const args = ['-norc', '-r', rel(path.join(out, 'yu-tex.rc'))]
  if (rc) args.push('-r', rel(rc))
  args.push(`-outdir=${rel(out)}`, '-jobname=output')
  if (!o.stopOnFirstError) args.push('-f')
  if (lastFailed.has(p.id)) args.push('-g')
  args.push(path.basename(main))

  const child = spawn(exe('latexmk'), args, { cwd, env: texEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const chunks: Buffer[] = []
  let size = 0
  const take = (b: Buffer) => { if ((size += b.length) < 8e6) chunks.push(b) }
  child.stdout.on('data', take)
  child.stderr.on('data', take)
  const done = new Promise<number>(r => {
    child.on('error', () => r(-1))
    child.on('close', c => r(c ?? -1))
  })
  const job: Job = { child, stopped: false, done }
  jobs.set(p.id, job)
  const code = await done
  if (jobs.get(p.id) === job) jobs.delete(p.id)
  if (job.stopped) {
    lastFailed.add(p.id)
    return empty('stopped')
  }

  const read = (n: string) => { try { return new TextDecoder().decode(fs.readFileSync(path.join(out, n))) } catch { return '' } }
  const log = read('output.log')
  const entries = [...parseLog(log, p.path, cwd), ...parseBlg(read('output.blg'))]
  const stdout = new TextDecoder().decode(Buffer.concat(chunks))
  if (code !== 0 && !entries.some(e => e.level === 'error'))
    entries.unshift({ level: 'error', message: $t('latexmk がエラーで終了しました'), content: stdout.slice(-3000) })
  const noOutput = /No pages of output|no output PDF file produced|Fatal error occurred/i.test(log)
  const hasPdf = fs.existsSync(path.join(out, 'output.pdf')) && !noOutput
  if (code !== 0) lastFailed.add(p.id)
  else lastFailed.delete(p.id)
  if (hasPdf) normalizeSynctex(p, cwd)
  return { status: code === 0 ? 'success' : 'error', hasPdf, entries, rawLog: log || stdout, outputFiles: outputs(p), ms: Date.now() - t0 }
}

export function outputs(p: Project): OutputFile[] {
  const d = buildDir(p)
  if (!fs.existsSync(d)) return []
  return fs.readdirSync(d, { withFileTypes: true })
    .filter(e => e.isFile() && e.name !== 'yu-tex.rc')
    .map(e => ({ name: e.name, size: fs.statSync(path.join(d, e.name)).size }))
}

/* ---- SyncTeX ----
 * synctex の Input 行はエンジンによって UTF-8 / CP932 と文字コードが異なり、Windows の日本語パスで壊れる。
 * そこでコンパイル後に Input 名を ASCII の連番 (f0.tex ...) に書き換えたコピーを作り、CLI にはそれを渡す。 */
const inputs = new Map<string, string[]>()
const syncDir = (p: Project) => path.join(buildDir(p), '_sync')

function normalizeSynctex(p: Project, cwd: string) {
  try {
    const src = gunzipSync(fs.readFileSync(path.join(buildDir(p), 'output.synctex.gz')))
    const files: string[] = []
    const text = src.toString('latin1').replace(/^Input:(\d+):(.*)$/gm, (all, tag: string, raw: string) => {
      const b = Buffer.from(raw.trimEnd(), 'latin1')
      for (const enc of ['utf-8', 'shift_jis']) {
        try {
          const r = toRel(new TextDecoder(enc, { fatal: true }).decode(b), p.path, cwd)
          if (!r) continue
          let k = files.indexOf(r)
          if (k < 0) k = files.push(r) - 1
          return `Input:${tag}:f${k}.tex`
        } catch { /* 次の文字コード */ }
      }
      return all
    })
    fs.mkdirSync(syncDir(p), { recursive: true })
    fs.writeFileSync(path.join(syncDir(p), 'output.synctex.gz'), gzipSync(Buffer.from(text, 'latin1'), { level: 1 }))
    fs.writeFileSync(path.join(syncDir(p), 'map.json'), JSON.stringify(files))
    inputs.set(p.id, files)
  } catch {
    inputs.delete(p.id)
  }
}
function inputList(p: Project): string[] {
  const c = inputs.get(p.id)
  if (c) return c
  try { return JSON.parse(fs.readFileSync(path.join(syncDir(p), 'map.json'), 'utf8')) } catch { return [] }
}
export async function forward(p: Project, pos: SourcePos): Promise<PdfBox[]> {
  const k = inputList(p).findIndex(f => f.toLowerCase() === pos.file.toLowerCase())
  if (k < 0) return []
  const out = await run('synctex', ['view', '-i', `${pos.line}:${pos.column}:f${k}.tex`, '-o', 'output.pdf'], { cwd: syncDir(p) })
  return parseBoxes(out.toString('latin1'))
}
export function parseBoxes(s: string): PdfBox[] {
  return s.split(/^Output:/m).slice(1).map(b => {
    const g = (k: string) => Number(new RegExp(`^${k}:(.*)$`, 'm').exec(b)?.[1])
    return { page: g('Page'), h: g('h'), v: g('v'), W: g('W'), H: g('H') }
  }).filter(b => b.page > 0 && Number.isFinite(b.h))
}
export async function inverse(p: Project, page: number, x: number, y: number): Promise<SourcePos | null> {
  const list = inputList(p)
  if (!list.length) return null
  const s = (await run('synctex', ['edit', '-o', `${page}:${x.toFixed(2)}:${y.toFixed(2)}:output.pdf`], { cwd: syncDir(p) })).toString('latin1')
  const k = /^Input:.*?f(\d+)\.tex\s*$/m.exec(s)
  const l = /^Line:(\d+)/m.exec(s)
  const c = /^Column:(-?\d+)/m.exec(s)
  return k && l && list[+k[1]] ? { file: list[+k[1]], line: +l[1], column: Math.max(0, +(c?.[1] ?? 0)) } : null
}

export async function wordCount(p: Project): Promise<WordCount> {
  const main = p.mainDoc || findMain(p.path)
  if (!main) throw new Error($t('メイン文書が見つかりません'))
  const out = await run('texcount', ['-merge', '-utf8', '-ch', '-nocol', '-nosub', path.basename(main)], { cwd: path.dirname(safe(p.path, main)), timeout: 60000 })
  const raw = new TextDecoder().decode(out)
  const g = (re: RegExp) => +(re.exec(raw)?.[1] ?? 0)
  return {
    text: g(/Words in text: (\d+)/), headers: g(/Words in headers: (\d+)/), captions: g(/Words outside text.*?: (\d+)/),
    nHeaders: g(/Number of headers: (\d+)/), inline: g(/Number of math inlines: (\d+)/), display: g(/Number of math displayed: (\d+)/), raw
  }
}

export async function lint(text: string, cwd: string): Promise<LintItem[]> {
  // ダッシュ長・空白の細かい指摘など、ノイズの多い項目は除外
  const off = [1, 3, 6, 8, 13, 24, 36, 44].map(n => `-n${n}`)
  const out = await run('chktex', ['-q', ...off, '-f%l\t%c\t%d\t%k\t%m\n'], { cwd, input: text })
  return new TextDecoder().decode(out).split(/\r?\n/).flatMap(l => {
    const [line, col, len, kind, message] = l.split('\t')
    return message ? [{ line: +line, col: +col, len: +len, message, severity: kind === 'Error' ? 'error' as const : 'warning' as const }] : []
  })
}
