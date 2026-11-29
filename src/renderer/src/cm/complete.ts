import { snippetCompletion, pickedCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'
import { get } from '../store'
import { $t } from '../i18n'

const words = (s: string) => s.trim().split(/\s+/)

const PLAIN = words(`
alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega
Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
leq geq neq approx equiv sim simeq cong propto ll gg subset supset subseteq supseteq in notin ni cup cap setminus emptyset varnothing forall exists nexists neg land lor
times div cdot pm mp ast star circ bullet oplus ominus otimes odot dagger ddagger wedge vee
leftarrow rightarrow leftrightarrow Leftarrow Rightarrow Leftrightarrow longrightarrow longleftarrow Longrightarrow mapsto longmapsto hookrightarrow uparrow downarrow updownarrow nearrow searrow rightleftharpoons iff implies to
infty partial nabla hbar ell Re Im aleph angle triangle prime ldots cdots vdots ddots dots quad qquad
sum prod int iint iiint oint bigcup bigcap bigoplus bigotimes coprod
sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh log ln lg exp min max sup inf lim limsup liminf det dim ker deg gcd arg Pr
left right bigl bigr Bigl Bigr biggl biggr langle rangle lfloor rfloor lceil rceil lVert rVert lvert rvert mid parallel perp
maketitle tableofcontents listoffigures listoftables newpage clearpage cleardoublepage pagebreak linebreak newline noindent indent par centering raggedright raggedleft appendix item today LaTeX TeX
bfseries itshape ttfamily sffamily rmfamily scshape mdseries normalfont tiny scriptsize footnotesize small normalsize large Large LARGE huge Huge
smallskip medskip bigskip hfill vfill hline toprule midrule bottomrule textwidth linewidth columnwidth textheight paperwidth
displaystyle textstyle scriptstyle nonumber notag limits nolimits protect relax makeatletter makeatother printbibliography onecolumn twocolumn frontmatter mainmatter backmatter printindex makeindex titlepage pause
`)
const ARG1 = words(`
section subsection subsubsection paragraph subparagraph chapter part section* subsection* subsubsection* chapter*
textbf textit texttt textsc textsf textrm textmd textup emph underline textsuperscript textsubscript text mbox fbox
mathbb mathcal mathbf mathrm mathit mathsf mathfrak mathscr boldsymbol bm operatorname hat bar tilde vec dot ddot widehat widetilde overline underbrace overbrace sqrt
caption title author date footnote footnotemark footnotetext thanks url hspace vspace hspace* vspace* phantom hphantom vphantom
label ref eqref pageref autoref nameref cref Cref vref cite citep citet parencite textcite autocite nocite footcite fullcite
input include includeonly bibliography bibliographystyle addbibresource graphicspath subfile
documentclass usepackage RequirePackage pagestyle thispagestyle pagenumbering begin end index usetheme usecolortheme frametitle framesubtitle institute color centerline
sisetup SI num unit qty DeclareMathOperator theoremstyle hypersetup geometry setmainfont setsansfont setmonofont setmainjfont setlength
`)
const SNIP: [string, string][] = [
  ['\\frac{}{}', '\\frac{#{}}{#{}}'], ['\\dfrac{}{}', '\\dfrac{#{}}{#{}}'], ['\\tfrac{}{}', '\\tfrac{#{}}{#{}}'], ['\\binom{}{}', '\\binom{#{}}{#{}}'],
  ['\\sqrt[]{}', '\\sqrt[#{n}]{#{}}'], ['\\overset{}{}', '\\overset{#{}}{#{}}'], ['\\underset{}{}', '\\underset{#{}}{#{}}'], ['\\stackrel{}{}', '\\stackrel{#{}}{#{}}'],
  ['\\href{}{}', '\\href{#{url}}{#{text}}'], ['\\textcolor{}{}', '\\textcolor{#{color}}{#{text}}'], ['\\colorbox{}{}', '\\colorbox{#{color}}{#{text}}'],
  ['\\includegraphics[]{}', '\\includegraphics[width=#{0.8}\\linewidth]{#{file}}'], ['\\includegraphics{}', '\\includegraphics{#{}}'],
  ['\\newcommand{}{}', '\\newcommand{\\#{name}}{#{definition}}'], ['\\renewcommand{}{}', '\\renewcommand{\\#{name}}{#{definition}}'], ['\\newenvironment{}{}{}', '\\newenvironment{#{name}}{#{before}}{#{after}}'], ['\\newtheorem{}{}', '\\newtheorem{#{theorem}}{#{Theorem}}'],
  ['\\multicolumn{}{}{}', '\\multicolumn{#{1:2}}{#{c}}{#{text}}'], ['\\multirow{}{}{}', '\\multirow{#{1:2}}{#{*}}{#{text}}'], ['\\cline{}', '\\cline{#{1-2}}'], ['\\cmidrule{}', '\\cmidrule{#{1-2}}'],
  ['\\usepackage[]{}', '\\usepackage[#{options}]{#{package}}'], ['\\documentclass[]{}', '\\documentclass[#{options}]{#{class}}'], ['\\setcounter{}{}', '\\setcounter{#{counter}}{#{1:0}}'], ['\\addtocounter{}{}', '\\addtocounter{#{counter}}{#{1:1}}'],
  ['\\left( \\right)', '\\left( #{} \\right)'], ['\\left[ \\right]', '\\left[ #{} \\right]'], ['\\left\\{ \\right\\}', '\\left\\\\{ #{} \\right\\\\}'],
  ['\\resizebox{}{}{}', '\\resizebox{#{\\linewidth}}{!}{#{}}'], ['\\parbox{}{}', '\\parbox{#{width}}{#{text}}'], ['\\ruby{}{}', '\\ruby{#{漢字}}{#{かんじ}}']
]

export const ENVS = words(`document figure figure* table table* tabular tabular* tabularx longtable itemize enumerate description equation equation* align align* gather gather* multline multline* alignat split cases matrix pmatrix bmatrix vmatrix Vmatrix array center flushleft flushright abstract quote quotation verse verbatim lstlisting minted minipage theorem lemma proof definition corollary proposition remark example frame block alertblock exampleblock columns column tikzpicture axis algorithm algorithmic titlepage thebibliography appendices subfigure subequations wrapfigure multicols tcolorbox`)
const ENV_BODY: Record<string, string> = {
  figure: '[htbp]\n\t\\centering\n\t\\includegraphics[width=0.8\\linewidth]{#{file}}\n\t\\caption{#{caption}}\n\t\\label{fig:#{label}}\n',
  table: '[htbp]\n\t\\centering\n\t\\caption{#{caption}}\n\t\\label{tab:#{label}}\n\t\\begin{tabular}{#{cc}}\n\t\t#{a} & #{b}\n\t\\end{tabular}\n',
  itemize: '\n\t\\item #{}\n', enumerate: '\n\t\\item #{}\n', description: '\n\t\\item[#{term}] #{}\n',
  tabular: '{#{cc}}\n\t#{a} & #{b}\n', array: '{#{cc}}\n\t#{a} & #{b}\n', minipage: '{#{0.45}\\linewidth}\n\t#{}\n', frame: '{#{title}}\n\t#{}\n', block: '{#{title}}\n\t#{}\n',
  equation: '\n\t#{}\n\t\\label{eq:#{label}}\n', column: '{#{0.5}\\textwidth}\n\t#{}\n', multicols: '{#{1:2}}\n\t#{}\n', thebibliography: '{#{1:99}}\n\t\\bibitem{#{key}} #{}\n'
}
const envBody = (n: string) => ENV_BODY[n] ?? '\n\t#{}\n'

export const PACKAGES = words(`amsmath amssymb amsthm mathtools bm physics siunitx graphicx xcolor color hyperref cleveref url geometry fancyhdr setspace titlesec enumitem booktabs multirow multicol tabularx longtable array caption subcaption subfig wrapfig float tikz pgfplots listings minted algorithm algorithmic algorithm2e algpseudocode natbib biblatex cite babel inputenc fontenc fontspec unicode-math lmodern microtype csquotes luatexja luatexja-fontspec luatexja-preset luatexja-ruby pxrubrica pxjahyper otf jlisting here ascmac tcolorbox mdframed todonotes lipsum blindtext chemformula mhchem circuitikz pdfpages rotating appendix xparse etoolbox newtxtext newtxmath plautopatch verbatim fancyvrb comment soul ulem parskip threeparttable makecell colortbl braket mathrsfs stmaryrd subfiles standalone`)
export const CLASSES = words(`article report book letter beamer memoir standalone scrartcl scrreprt scrbook jlreq jsarticle jsreport jsbook ltjsarticle ltjsreport ltjsbook ltjarticle bxjsarticle jarticle ujarticle IEEEtran acmart elsarticle llncs revtex4-2 amsart exam moderncv ieicej ipsj`)
const BSTS = words(`plain unsrt alpha abbrv ieeetr acm siam apalike plainnat unsrtnat abbrvnat IEEEtran jplain junsrt jalpha jabbrv jecon`)

const baseCommands: Completion[] = [
  ...PLAIN.map(w => ({ label: '\\' + w, type: 'keyword' })),
  ...ARG1.map(w => snippetCompletion(`\\${w}{#{}}`, { label: `\\${w}{}`, type: 'function' })),
  ...SNIP.map(([label, t]) => snippetCompletion(t, { label, type: 'function' })),
  ...ENVS.map(e => snippetCompletion(`\\begin{${e}}${envBody(e)}\\end{${e}}`, { label: `\\begin{${e}}`, type: 'class', detail: $t('環境'), boost: -1 }))
]

/** 引数の補完候補を作る。確定時は後ろの閉じ括弧までカーソルを進める */
function argApply(text: string) {
  return (view: EditorView, c: Completion, from: number, to: number) => {
    const close = view.state.sliceDoc(to, to + 1) === '}'
    const insert = close ? text : text + '}'
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + text.length + 1 }, annotations: pickedCompletion.of(c), userEvent: 'input.complete' })
  }
}
const arg = (label: string, extra: Partial<Completion> = {}): Completion => ({ label, apply: argApply(label), ...extra })

export function latexCompletions(ctx: CompletionContext): CompletionResult | null {
  const line = ctx.state.doc.lineAt(ctx.pos)
  const before = line.text.slice(0, ctx.pos - line.from)
  if (/(^|[^\\])%/.test(before)) return null
  const index = get().index

  const m = /\\([A-Za-z]+)\*?(?:\[[^\]]*\])*\{(?:[^{}]*,)?\s*([^{},]*)$/.exec(before)
  if (m) {
    const [, cmd, typed] = m
    const from = ctx.pos - typed.length
    const res = (options: Completion[]): CompletionResult => ({ from, options, validFor: /^[^{},\\]*$/ })
    if (cmd === 'begin') {
      const all = [...new Set([...ENVS, ...index.environments])]
      return res(all.map(e => ({
        label: e, type: 'class',
        apply: (view: EditorView, c: Completion, f: number, t: number) => {
          if (view.state.sliceDoc(t, t + 1) === '}') t++
          const tail = view.state.sliceDoc(t, Math.min(view.state.doc.length, t + 4000))
          const closed = new RegExp(`^[\\s\\S]*?\\\\end\\{${e.replace(/\*/g, '\\*')}\\}`).test(tail) && !tail.slice(0, 200).includes('\\begin{')
          if (closed) { view.dispatch({ changes: { from: f, to: t, insert: e + '}' }, selection: { anchor: f + e.length + 1 }, annotations: pickedCompletion.of(c) }); return }
          ;(snippetCompletion(`${e}}${envBody(e)}\\end{${e}}`, { label: e }).apply as (v: EditorView, c: Completion, f: number, t: number) => void)(view, c, f, t)
        }
      })))
    }
    if (cmd === 'end') {
      const open: string[] = []
      for (const x of ctx.state.sliceDoc(0, line.from + m.index).matchAll(/\\(begin|end)\{([^}]+)\}/g)) x[1] === 'begin' ? open.push(x[2]) : open.pop()
      return res([...new Set(open.reverse())].map((e, i) => arg(e, { type: 'class', boost: -i })))
    }
    if (/ref$/i.test(cmd)) return res(index.labels.map(l => arg(l.key, { type: 'variable', detail: `${l.file}:${l.line}` })))
    if (/cite/i.test(cmd)) return res(index.cites.map(c => arg(c.key, { type: 'text', detail: [c.author.split(/ and /)[0], c.year].filter(Boolean).join(' '), info: c.title || undefined })))
    const files = (re: RegExp, strip = false) => res(index.files.filter(f => re.test(f)).map(f => arg(strip ? f.replace(re, '') : f, { type: 'namespace' })))
    if (cmd === 'includegraphics') return files(/\.(png|jpe?g|pdf|eps|svg)$/i)
    if (cmd === 'input' || cmd === 'include' || cmd === 'subfile' || cmd === 'includeonly') return files(/\.(tex|tikz)$/i, true)
    if (cmd === 'bibliography') return files(/\.bib$/i, true)
    if (cmd === 'addbibresource') return files(/\.bib$/i)
    if (cmd === 'lstinputlisting' || cmd === 'verbatiminput') return files(/./)
    if (cmd === 'usepackage' || cmd === 'RequirePackage') return res([...PACKAGES, ...index.files.filter(f => /\.sty$/.test(f)).map(f => f.replace(/\.sty$/, ''))].map(p => arg(p, { type: 'namespace' })))
    if (cmd === 'documentclass') return res(CLASSES.map(p => arg(p, { type: 'namespace' })))
    if (cmd === 'bibliographystyle') return res(BSTS.map(p => arg(p)))
  }
  const w = ctx.matchBefore(/\\[A-Za-z@]*\*?/)
  if (!w || (w.to - w.from < 2 && !ctx.explicit)) return null
  const seen = new Set<string>()
  const user = index.commands.filter(c => !seen.has(c.name) && seen.add(c.name)).map(c =>
    c.args ? snippetCompletion(`\\${c.name}${'{#{}}'.repeat(c.args)}`, { label: `\\${c.name}${'{}'.repeat(c.args)}`, type: 'function', detail: $t('定義済み'), boost: 2 })
      : { label: '\\' + c.name, type: 'keyword', detail: $t('定義済み'), boost: 2 })
  const envs = [...new Set(index.environments)].filter(e => !ENVS.includes(e)).map(e => snippetCompletion(`\\begin{${e}}\n\t#{}\n\\end{${e}}`, { label: `\\begin{${e}}`, type: 'class', detail: $t('環境') }))
  return { from: w.from, options: [...user, ...envs, ...baseCommands.filter(c => !seen.has(c.label.slice(1).replace(/[{[].*$/, '')))], validFor: /^\\[A-Za-z@]*\*?$/ }
}

export function bibCompletions(ctx: CompletionContext): CompletionResult | null {
  const w = ctx.matchBefore(/@\w*/)
  if (!w) return null
  const t = (n: string, fields: string[]) => snippetCompletion(`@${n}{#{key},\n${fields.map(f => `\t${f} = {#{}}`).join(',\n')}\n}`, { label: '@' + n, type: 'class' })
  return {
    from: w.from, validFor: /^@\w*$/, options: [
      t('article', ['author', 'title', 'journal', 'volume', 'number', 'pages', 'year']), t('book', ['author', 'title', 'publisher', 'year']),
      t('inproceedings', ['author', 'title', 'booktitle', 'pages', 'year']), t('incollection', ['author', 'title', 'booktitle', 'editor', 'publisher', 'year']),
      t('phdthesis', ['author', 'title', 'school', 'year']), t('mastersthesis', ['author', 'title', 'school', 'year']), t('techreport', ['author', 'title', 'institution', 'year']),
      t('misc', ['author', 'title', 'howpublished', 'year']), t('online', ['author', 'title', 'url', 'urldate', 'year'])
    ]
  }
}
