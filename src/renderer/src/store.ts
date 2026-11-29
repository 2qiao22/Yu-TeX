import { create } from 'zustand'
import type { CompileResult, Project, ProjectIndex, Settings, TreeNode } from '../../shared/types'
import { api } from './api'

export type Layout = 'both' | 'editor' | 'pdf' | 'detached'
export type ModalName = 'settings' | 'wordcount' | 'hotkeys' | 'table' | 'figure' | 'link' | null
export type SettingsTab = 'editor' | 'compiler' | 'appearance' | 'app'
export interface OpenDoc { path: string; kind: 'text' | 'image' | 'pdf' | 'binary'; size?: number }
interface State {
  settings: Settings
  project: Project | null
  tree: TreeNode[]
  index: ProjectIndex
  doc: OpenDoc | null
  selected: string[]
  compiling: boolean
  result: CompileResult | null
  pdfVersion: number
  hasPdf: boolean
  showLogs: boolean
  layout: Layout
  rail: 'files' | 'search' | null
  history: boolean
  visual: boolean
  symbols: boolean
  terminal: boolean
  dirty: boolean
  modal: ModalName
  settingsTab: SettingsTab
}
const EMPTY_INDEX: ProjectIndex = { labels: [], cites: [], commands: [], environments: [], files: [] }
export const initialProjectState = {
  project: null, tree: [], index: EMPTY_INDEX, doc: null, selected: [], compiling: false, result: null,
  hasPdf: false, showLogs: false, rail: 'files' as const, history: false, visual: false, symbols: false, terminal: false, dirty: false, modal: null
}
export const useStore = create<State>(() => ({
  settings: null as unknown as Settings, pdfVersion: 0, layout: 'both', settingsTab: 'editor', ...initialProjectState
}))
export const get = useStore.getState
export const set = useStore.setState

export async function refreshTree() {
  const id = get().project?.id
  if (!id) return
  const [tree, index] = await Promise.all([api.tree(id), api.index(id)])
  if (get().project?.id === id) set({ tree, index })
}
export async function saveSettings(patch: Partial<Settings>) {
  set({ settings: { ...get().settings, ...patch } })
  await api.setSettings(patch)
}
export async function patchProject(patch: Parameters<typeof api.patchProject>[1]) {
  const p = get().project
  if (!p) return
  const next = await api.patchProject(p.id, patch)
  if (get().project?.id === p.id) set({ project: next })
}
