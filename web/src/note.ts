const FADE = 450, READ = 2600
let leaving = 0

/** A line above the buttons. It rises in, and one that is only passing fades again once it has been read. */
export function tell(words: string, passing = false) {
  const note = document.getElementById('note')!
  clearTimeout(leaving)
  const leave = () => {
    note.classList.remove('said')
    leaving = window.setTimeout(() => { note.textContent = '' }, FADE)
  }
  if (!words) { if (note.textContent) leave(); return }
  note.textContent = words
  void note.offsetWidth // start from below, even if the last words were still leaving
  note.classList.add('said')
  if (passing) leaving = window.setTimeout(leave, READ)
}

/** Change what a button says, letting its neighbours slide to make room instead of jumping. */
export function relabel(button: HTMLElement, words: string) {
  if (button.textContent === words) return
  const before = button.getBoundingClientRect().width
  button.textContent = words
  const after = button.getBoundingClientRect().width
  if (!before || !after || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  button.animate([{ width: `${before}px` }, { width: `${after}px` }], { duration: 420, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
  button.animate([{ color: 'transparent' }, { color: 'transparent', offset: 0.3 }, {}], { duration: 560, easing: 'ease' })
}
