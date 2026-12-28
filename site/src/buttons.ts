export function button(host: HTMLElement, id: string, text: string, more: Partial<HTMLButtonElement> = {}) {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, ...more })
  b.dataset.id = id
  host.append(b)
  return b
}
