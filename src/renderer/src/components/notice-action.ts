/** A button in a notice. In a file of its own, so that rules about notices can be tested without the window. */
export interface NoticeAction {
  label: string
  run(): void
}
