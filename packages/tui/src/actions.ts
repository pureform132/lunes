/** Callbacks that the renderer wires to clicks (mouse) and dialogs. */
import type { PermissionMode, Session, Skill } from "@lunes/core"
import type { ModelChoice, PaletteItem, PickerOption, View } from "./state"

export type McpAction = "primary" | "login" | "reconnect" | "logout" | "toggle" | "add" | "remove"

export interface FrameActions {
  openLink?: (url: string) => void
  toggleCard?: (key: string) => void
  openDetail?: (title: string, lines: string[]) => void
  openContext?: () => void
  goView?: (view: View) => void
  openSession?: (session: Session) => void
  newSession?: () => void
  closeSessionTab?: (session: Session) => void
  openPalette?: () => void
  openModelPicker?: () => void
  openMention?: () => void
  openSessionsDialog?: () => void
  openPicker?: (kind: "effort" | "agents") => void
  closePicker?: () => void
  pickOption?: (item: PickerOption) => void
  toggleAgentMode?: () => void
  cyclePermissions?: () => void
  setPermissionMode?: (mode: PermissionMode) => void
  toggleTheme?: () => void
  requestExit?: () => void
  toggleSidebar?: () => void
  toggleAllCards?: () => void
  pickPalette?: (item: PaletteItem) => void
  pickModel?: (item: ModelChoice) => void
  pickMention?: (skill: Skill) => void
  pickSession?: (session: Session | null) => void
  closePalette?: () => void
  closeModelPicker?: () => void
  closeSessionSwitcher?: () => void
  closeMention?: () => void
  mcpAction?: (name: string, action: McpAction) => void
  listAction?: (action: string) => void
  selectRow?: (index: number) => void
  selectOnly?: (index: number) => void
  modalPermission?: (index: number) => void
  modalConfirm?: (ok: boolean) => void
  modalSubmit?: () => void
  modalClose?: () => void
  modalPickOption?: (option: string) => void
  modalScroll?: (delta: number) => void
  scrollChat?: (delta: number) => void
}
