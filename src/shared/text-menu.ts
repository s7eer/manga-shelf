/** What can be done with the text under the mouse, for the menu of the right mouse button. */
export interface TextMenu {
  x: number
  y: number
  /** A field to type in. Elsewhere marked text can only be copied. */
  field: boolean
  cut: boolean
  copy: boolean
  paste: boolean
  all: boolean
}
