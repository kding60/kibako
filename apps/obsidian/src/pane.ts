/** What scrolls the page this is on. */
export function paneOf(el: Element): HTMLElement | null {
  let pane = el.parentElement;
  while (
    pane &&
    !(pane.scrollHeight > pane.clientHeight && /auto|scroll/.test(getComputedStyle(pane).overflowY))
  )
    pane = pane.parentElement;
  return pane;
}
