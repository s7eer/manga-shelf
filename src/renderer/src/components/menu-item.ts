/** One line of a small menu (PopMenu.tsx). */
export interface MenuItem {
  label: string
  run(): void
  /** One of several, and whether it is the one that counts. */
  checked?: boolean
  /** It takes something away. */
  danger?: boolean
  /** What tests call it. */
  testId?: string
}
