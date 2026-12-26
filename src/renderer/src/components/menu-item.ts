/** One line of a small menu (PopMenu.tsx). */
export interface MenuItem {
  label: string
  run(): void
  /** One of several, and whether it is the one that counts. */
  checked?: boolean
  /** It has its place in the menu, but there is nothing to do it with. */
  disabled?: boolean
  /** It takes something away. */
  danger?: boolean
  /** A line above it: here begins something else. */
  apart?: boolean
  /** What tests call it. */
  testId?: string
}
