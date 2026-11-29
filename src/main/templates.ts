import type { Compiler } from '../shared/types'

export interface Template { id: string; compiler: Compiler; files: (title: string) => Record<string, string> }

const REFS = `@article{knuth1984,
  author  = {Donald E. Knuth},
  title   = {Literate Programming},
  journal = {The Computer Journal},
  volume  = {27},
  number  = {2},
  pages   = {97--111},
  year    = {1984}
}

@book{lamport1994,
  author    = {Leslie Lamport},
  title     = {LaTeX: A Document Preparation System},
  publisher = {Addison-Wesley},
  edition   = {2nd},
  year      = {1994}
}
`
const JA_BODY = (cite: string) => String.raw`
\section{はじめに}
このプロジェクトは日本語論文・レポート用のテンプレートです。
左側で編集し、「再コンパイル」(Ctrl+Enter) を押すと右側に PDF が表示されます。

\section{数式}
文中の数式は $E = mc^2$ のように書けます。番号付きの数式は式~\eqref{eq:gauss} のようになります。
\begin{equation}
  \int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
  \label{eq:gauss}
\end{equation}

\section{表}
表~\ref{tab:sample} に例を示します。
\begin{table}[htbp]
  \centering
  \caption{サンプルの表}
  \label{tab:sample}
  \begin{tabular}{lcr}
    \hline
    項目 & 個数 & 価格 \\
    \hline
    りんご & 3 & 450 \\
    みかん & 5 & 300 \\
    \hline
  \end{tabular}
\end{table}

\section{箇条書き}
\begin{itemize}
  \item 参考文献の引用~${cite}
  \item \textbf{太字}や\textit{Italic}
\end{itemize}
`

export const TEMPLATES: Template[] = [
  {
    id: 'blank', compiler: 'pdflatex',
    files: t => ({
      'main.tex': String.raw`\documentclass{article}
\usepackage{graphicx} % Required for inserting images

\title{${t}}
\author{}
\date{\today}

\begin{document}

\maketitle

\section{Introduction}

\end{document}
`
    })
  },
  {
    id: 'blank-ja', compiler: 'lualatex',
    files: t => ({
      'main.tex': String.raw`\documentclass{jlreq}
\usepackage{graphicx}

\title{${t}}
\author{}
\date{\today}

\begin{document}

\maketitle

\section{はじめに}

\end{document}
`
    })
  },
  {
    id: 'example', compiler: 'pdflatex',
    files: t => ({
      'main.tex': String.raw`\documentclass{article}

\usepackage[english]{babel}
\usepackage[a4paper,margin=2.5cm]{geometry}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage[colorlinks=true, allcolors=blue]{hyperref}

\title{${t}}
\author{You}

\begin{document}
\maketitle

\begin{abstract}
Your abstract.
\end{abstract}

\section{Introduction}
Edit the source on the left and press \textbf{Recompile} to see the result on the right.
Double-click on the PDF to jump to the corresponding source line.

\section{Some examples to get started}

\subsection{How to add Tables}
See Table~\ref{tab:widgets} for an example.

\begin{table}
\centering
\begin{tabular}{l|r}
Item & Quantity \\\hline
Widgets & 42 \\
Gadgets & 13
\end{tabular}
\caption{\label{tab:widgets}An example table.}
\end{table}

\subsection{How to write Mathematics}
Let $X_1, X_2, \ldots, X_n$ be a sequence of independent and identically distributed random variables with $\text{E}[X_i] = \mu$ and $\text{Var}[X_i] = \sigma^2 < \infty$, and let
\[
S_n = \frac{X_1 + X_2 + \cdots + X_n}{n} = \frac{1}{n}\sum_{i=1}^{n} X_i
\]
denote their mean.

\subsection{How to add Lists}
\begin{enumerate}
\item Like this,
\item and like this.
\end{enumerate}

\subsection{How to add Citations}
You can cite entries of a \verb|.bib| file, like \cite{knuth1984,lamport1994}.

\bibliographystyle{alpha}
\bibliography{references}

\end{document}
`,
      'references.bib': REFS
    })
  },
  {
    id: 'lualatex-ja', compiler: 'lualatex',
    files: t => ({
      'main.tex': String.raw`\documentclass[a4paper,11pt]{jlreq}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage[hidelinks]{hyperref}

\title{${t}}
\author{著者名}
\date{\today}

\begin{document}
\maketitle
${JA_BODY(String.raw`\cite{knuth1984}`)}
\bibliographystyle{unsrt}
\bibliography{references}

\end{document}
`,
      'references.bib': REFS
    })
  },
  {
    id: 'uplatex-ja', compiler: 'uplatex',
    files: t => ({
      'main.tex': String.raw`\documentclass[uplatex,dvipdfmx,a4paper,11pt]{jsarticle}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage[hidelinks]{hyperref}
\usepackage{pxjahyper}

\title{${t}}
\author{著者名}
\date{\today}

\begin{document}
\maketitle
${JA_BODY(String.raw`\cite{knuth1984}`)}
\bibliographystyle{junsrt}
\bibliography{references}

\end{document}
`,
      'references.bib': REFS
    })
  },
  {
    id: 'report-ja', compiler: 'lualatex',
    files: t => ({
      'main.tex': String.raw`\documentclass[a4paper,11pt,report]{jlreq}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage[hidelinks]{hyperref}

\title{${t}}
\author{著者名}
\date{\today}

\begin{document}
\maketitle
\tableofcontents

\include{chapters/introduction}
\include{chapters/conclusion}

\bibliographystyle{unsrt}
\bibliography{references}
\end{document}
`,
      'chapters/introduction.tex': String.raw`\chapter{序論}
\label{chap:introduction}
研究の背景を述べる~\cite{lamport1994}。

\section{目的}
`,
      'chapters/conclusion.tex': String.raw`\chapter{結論}
\label{chap:conclusion}
第~\ref{chap:introduction} 章で述べた目的に対する結論を述べる。
`,
      'references.bib': REFS
    })
  },
  {
    id: 'beamer-ja', compiler: 'lualatex',
    files: t => ({
      'main.tex': String.raw`\documentclass[aspectratio=169,11pt]{beamer}
\usepackage{luatexja}
\renewcommand{\kanjifamilydefault}{\gtdefault}
\usetheme{Madrid}

\title{${t}}
\author{発表者}
\date{\today}

\begin{document}

\begin{frame}
  \titlepage
\end{frame}

\begin{frame}{目次}
  \tableofcontents
\end{frame}

\section{はじめに}
\begin{frame}{はじめに}
  \begin{itemize}
    \item 項目 1
    \item 項目 2
  \end{itemize}
  \begin{block}{オイラーの公式}
    \[ e^{i\theta} = \cos\theta + i\sin\theta \]
  \end{block}
\end{frame}

\end{document}
`
    })
  }
]
