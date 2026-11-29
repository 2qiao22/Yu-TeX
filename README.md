# Yu-TeX

An offline LaTeX editor for Windows: source on the left, live PDF on the right, compiled with your local TeX Live. UI in Japanese and English.

![Yu-TeX](docs/screenshot.png)

Overleaf のような操作感で使える、完全オフラインの LaTeX エディタ(Windows デスクトップアプリ)です。
左がエディタ、右が PDF プレビュー。コンパイルは PC にインストールされた TeX Live(latexmk)で行います。

## インストール

**[⬇ Yu-TeX-Setup.exe(インストーラー)](https://github.com/2qiao22/Yu-TeX/releases/latest/download/Yu-TeX-Setup.exe)** ・ [Yu-TeX-Portable.exe(インストール不要版)](https://github.com/2qiao22/Yu-TeX/releases/latest/download/Yu-TeX-Portable.exe) ・ [すべてのバージョン](https://github.com/2qiao22/Yu-TeX/releases)

必要なもの: 64 ビット版 Windows、[TeX Live](https://www.tug.org/texlive/windows.html)

1. TeX Live が入っていない場合は、先に [TeX Live](https://www.tug.org/texlive/windows.html) をインストールします。
2. `Yu-TeX-Setup.exe` をダウンロードして実行します(管理者権限は不要)。
3. 「Windows によって PC が保護されました」と表示されたら **詳細情報 → 実行** を選びます(コード署名をしていないためです)。
4. デスクトップまたはスタートメニューから **Yu-TeX** を起動し、「新規プロジェクト」から始めます。Overleaf からダウンロードした ZIP は一覧画面にドロップすると取り込めます。

- TeX Live は自動で検出します。見つからない場合は 設定 > アプリ で bin フォルダを指定してください。
- 更新: 新しいインストーラーを実行すると上書きされます。設定と文書は残ります。
- アンインストール: Windows の 設定 > アプリ > インストールされているアプリ から行います。`ドキュメント\Yu-TeX` の文書は残ります。

<details>
<summary>English</summary>

Requires 64-bit Windows and [TeX Live](https://www.tug.org/texlive/windows.html). Download and run [Yu-TeX-Setup.exe](https://github.com/2qiao22/Yu-TeX/releases/latest/download/Yu-TeX-Setup.exe) (no administrator rights needed), or use the [portable version](https://github.com/2qiao22/Yu-TeX/releases/latest/download/Yu-TeX-Portable.exe). The executables are not code-signed, so SmartScreen may warn on first launch: choose **More info → Run anyway**. The UI language can be changed at the top right of the project list.

</details>

## 開発

ソースから動かすには Node.js 22 以降が必要です。

```
git clone https://github.com/2qiao22/Yu-TeX.git
cd Yu-TeX
npm install
npm start
```

| 目的 | コマンド |
| --- | --- |
| 準備(初回のみ) | `npm install` |
| 起動(ビルドして実行) | `npm start` |
| 開発モード | `npm run dev` |
| インストーラー / ポータブル版の作成 | `npm run dist`(`dist/` に出力) |
| テスト(実際の TeX Live を使用) | `npm test` |
| 画面操作の E2E テスト | `npm run e2e` |

`package.json` の version と同じ `v` 付きのタグ(例: `v0.3.0`)を push すると、GitHub Actions がビルドして Releases に公開します。

## 主な機能

- **一覧**: 新規作成(空・サンプル・日本語テンプレート)、ZIP 取り込み、既存フォルダを開く、検索、アーカイブ、ゴミ箱
- **エディタ**: 色分け、補完(コマンド・環境・`\ref`・`\cite`・ファイル名・自作コマンド)、折りたたみ、検索置換、数式プレビュー、Vim / Emacs、テーマ 10 種、コードチェック、スペルチェック
- **ビジュアルエディタ**: 見出し・数式・表・画像・リストを整形表示したまま編集
- **挿入**: 図(ドロップ・貼り付け可)、表、記号パレット、リンク
- **コンパイル**: pdfLaTeX / LaTeX / XeLaTeX / LuaLaTeX / upLaTeX / pLaTeX、自動コンパイル、下書きモード、停止、最初から再コンパイル
- **ログ**: エラー・警告・組版に分類、日本語の解説、クリックで該当行へ
- **PDF**: ズーム、検索、プレゼンテーション、別ウィンドウ、暗色表示、SyncTeX(ダブルクリックでソースへ / 矢印ボタンで PDF へ)
- **履歴**: コンパイルごとに自動記録、差分表示、ラベル、ファイル単位・全体の復元
- **ターミナル**: エディタ下部に表示(Ctrl+J)。PowerShell / コマンドプロンプト / Git Bash / WSL をタブで切替。TeX Live に PATH が通った状態でプロジェクトのフォルダから始まる
- **言語**: 日本語 / English(一覧画面右上、または 設定 > アプリ)。言語の追加は `src/shared/i18n.ts` と辞書ファイル
- **その他**: プロジェクト内検索、アウトライン、単語数カウント、ダークモード

## データの場所

- プロジェクト: `ドキュメント\Yu-TeX\<プロジェクト名>`(普通のフォルダ。設定で変更可)
- コンパイルの生成物: 各プロジェクトの `.texbuild`(削除しても問題ありません)
- 設定・変更履歴: `%APPDATA%\Yu-TeX`

## 安全性

`-shell-escape` と `latexmkrc`(任意のプログラムを実行できる)は、プロジェクトごとに許可するまで無効です。

## ライセンス

[MIT License](LICENSE)。同梱ライブラリのライセンスは [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) を参照してください。

本ソフトウェアは Overleaf とは無関係の独立したプロジェクトであり、Overleaf による提供・承認を受けたものではありません。
Overleaf は各権利者の商標です。 / Not affiliated with or endorsed by Overleaf.
