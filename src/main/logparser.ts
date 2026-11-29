import path from 'node:path'
import type { LogEntry } from '../shared/types'
import { $t } from './i18n'

const HINTS: [RegExp, string][] = [
  [/Undefined control sequence/, '定義されていないコマンドです。綴りの間違いか、必要なパッケージ(\\usepackage)の読み込み忘れがないか確認してください。'],
  [/Missing \$ inserted/, '数式用の記号(_ や ^ など)が数式モードの外で使われています。$...$ で囲むか、\\_ のようにエスケープしてください。'],
  [/File [`'].+?' not found/, 'ファイルが見つかりません。ファイル名・パスを確認してください。.sty の場合はパッケージが TeX Live にインストールされていない可能性があります(tlmgr install で追加できます)。'],
  [/Environment .+ undefined/, '定義されていない環境です。環境名の綴りと、必要なパッケージを確認してください。'],
  [/\\begin\{.+?\}.*ended by \\end\{.+?\}/, '\\begin と \\end の環境名が一致していません。'],
  [/Runaway argument|Paragraph ended before/, '閉じ括弧 } が足りない可能性があります。'],
  [/Too many \}'s|Extra \}/, '閉じ括弧 } が多すぎます。'],
  [/Missing \\begin\{document\}/, '\\begin{document} の前に文字が置かれているか、プリアンブルに誤りがあります。'],
  [/Extra alignment tab/, '表や行列の列数(&)が、指定した列数より多くなっています。行末の \\\\ 忘れも確認してください。'],
  [/Misplaced alignment tab/, '& を表・行列の外で使っています。文字として出す場合は \\& と書きます。'],
  [/Reference .+ undefined/, '参照先の \\label が見つかりません。ラベル名を確認してください。'],
  [/Citation .+ undefined/, '引用キーが見つかりません。.bib ファイルのキーと \\bibliography / \\addbibresource を確認してください。'],
  [/multiply.defined/, '同じラベルが複数回定義されています。'],
  [/Overfull \\hbox/, '行が版面からはみ出しています。文章の言い換えや、図・数式の幅の調整を検討してください。'],
  [/Unicode character/, 'この文字は現在の設定では扱えません。日本語を使う場合はコンパイラを LuaLaTeX / upLaTeX に変更してください。'],
  [/Cannot determine size of graphic|No BoundingBox/, '画像サイズを取得できません。upLaTeX / pLaTeX では \\documentclass のオプションに dvipdfmx を付けてください。'],
  [/Option clash/, '同じパッケージが異なるオプションで複数回読み込まれています。'],
  [/Double (super|sub)script/, '上付き・下付きが二重です。{} で囲んでグループ化してください。'],
  [/fontspec.*(XeTeX|LuaTeX)|requires either XeTeX or LuaTeX/i, 'このパッケージは XeLaTeX / LuaLaTeX が必要です。メニューからコンパイラを変更してください。'],
  [/Emergency stop|Fatal error/, '致命的なエラーで処理が中断されました。これより前に表示されているエラーを先に修正してください。']
]
const hintFor = (m: string): string | undefined => { const h = HINTS.find(([re]) => re.test(m))?.[1]; return h && $t(h) }

/** ログ中のパスをプロジェクト相対に変換。プロジェクト外なら undefined */
export function toRel(file: string | undefined, root: string, cwd: string): string | undefined {
  if (!file) return undefined
  const rel = path.relative(root, path.resolve(cwd, file)).replace(/\\/g, '/')
  return !rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.startsWith('.texbuild') ? undefined : rel
}

const FILE_LINE = /^((?:[A-Za-z]:)?[^:*?"<>|()]+\.[A-Za-z0-9]+):(\d+): (.*)$/

export function parseLog(log: string, root: string, cwd: string): LogEntry[] {
  const lines = log.split(/\r?\n/)
  const entries: LogEntry[] = []
  const stack: (string | null)[] = []
  const current = () => stack.findLast(s => s !== null) ?? undefined
  const add = (level: LogEntry['level'], message: string, file: string | undefined, line: number | undefined, content: string) => {
    const f = toRel(file, root, cwd)
    entries.push({ level, message: message.trim(), file: f, line: f ? line : undefined, content: content.trim(), hint: hintFor(message) })
  }
  const walk = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') {
        const m = /^\((?:"([^"]+)"|([^\s()[\]{}"<>]+))/.exec(s.slice(i))
        const p = m?.[1] ?? m?.[2]
        const isFile = !!p && (/[\\/]/.test(p) || /\.[A-Za-z]{2,5}$/.test(p))
        stack.push(isFile ? p : null)
        if (isFile) i += m![0].length - 1
      } else if (s[i] === ')') stack.pop()
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const err = FILE_LINE.exec(l) ?? /^()()! (.*)$/.exec(l)
    if (err) {
      let message = err[3]
      let line = err[2] ? +err[2] : undefined
      const block = [l]
      let j = i + 1
      for (; j < lines.length && j < i + 14; j++) {
        const n = lines[j]
        if (/^! /.test(n) || FILE_LINE.test(n) || /^Here is how much/.test(n)) break
        const cont = /^\([\w.@-]+\)\s{2,}(\S.*)$/.exec(n) // パッケージエラーの継続行
        if (cont) message += ' ' + cont[1]
        block.push(n)
        const ln = /^l\.(\d+) /.exec(n)
        if (ln) {
          line ??= +ln[1]
          if (lines[j + 1] !== undefined) block.push(lines[++j])
          j++
          break
        }
      }
      // 直前のエラーに付随する「Fatal error」は重複なので出さない
      if (!/Fatal error occurred/.test(message) || !entries.some(e => e.level === 'error'))
        add('error', message, err[1] || current(), line, block.join('\n'))
      i = j - 1
      continue
    }
    const w = /^(LaTeX|LaTeX Font|Package \S+|Class \S+|pdfTeX|LuaTeX|Module \S+) [Ww]arning:? ?(.*)$/.exec(l)
    if (w) {
      const block = [l]
      let msg = (w[1] === 'LaTeX' ? '' : w[1] + ': ') + w[2]
      while (i + 1 < lines.length && /^\([\w.@-]+\)\s{2,}/.test(lines[i + 1])) {
        block.push(lines[++i])
        msg += ' ' + lines[i].replace(/^\([\w.@-]+\)\s+/, '')
      }
      const ln = /on input line (\d+)\.?/.exec(msg)
      add('warning', msg.replace(/ on input line \d+\.?/, ''), current(), ln ? +ln[1] : undefined, block.join('\n'))
      continue
    }
    if (/^(Over|Under)full \\[hv]box /.test(l)) {
      const ln = /lines? (\d+)(?:--(\d+))?/.exec(l)
      const block = [l]
      if (ln && lines[i + 1]) block.push(lines[++i])
      add('typesetting', l, current(), ln ? +ln[1] : undefined, block.join('\n'))
      continue
    }
    if (/^Missing character:/.test(l)) {
      add('warning', l, current(), undefined, l)
      continue
    }
    walk(l)
  }
  const seen = new Set<string>()
  return entries.filter(e => {
    const k = [e.level, e.message, e.file, e.line].join('|')
    return !seen.has(k) && !!seen.add(k)
  })
}

export function parseBlg(blg: string): LogEntry[] {
  const out: LogEntry[] = []
  const lines = blg.split(/\r?\n/)
  lines.forEach((l, i) => {
    let m: RegExpExecArray | null
    if ((m = /^Warning--(.*)$/.exec(l)) || (m = /> WARN - (.*)$/.exec(l))) {
      out.push({ level: 'warning', message: 'BibTeX: ' + m[1], content: l })
    } else if ((m = /> ERROR - (.*)$/.exec(l))) {
      out.push({ level: 'error', message: 'Biber: ' + m[1], content: l })
    } else if ((m = /^(.*)---line (\d+) of file (.+)$/.exec(l))) {
      out.push({
        level: 'error', message: 'BibTeX: ' + (m[1] || lines[i - 1] || ''),
        file: m[3].replace(/\\/g, '/').replace(/^\.\//, ''), line: +m[2], content: l
      })
    } else if ((m = /^I couldn't open (?:database|style) file (.+)$/.exec(l))) {
      out.push({ level: 'error', message: $t('BibTeX: ファイルを開けません: {0}', m[1]), content: l })
    }
  })
  return out
}
