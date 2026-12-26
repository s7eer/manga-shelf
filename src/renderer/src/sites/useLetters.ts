import { useEffect, useState } from 'react'
import { isPlain } from '../home/day-page'

/** Names in Arabic letters are measured, and that needs the letters. What it gives changes when they have come. */
export function useLetters(name: string): number {
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (isPlain(name)) return
    let gone = false
    void Promise.all([400, 700].map((weight) => document.fonts.load(`${weight} 100px 'Readex Pro'`, name))).then(() => { if (!gone) setTurn((old) => old + 1) }, () => {})
    return () => { gone = true }
  }, [name])
  return turn
}
