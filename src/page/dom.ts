export function element(id: string) {
  const node = document.getElementById(id)
  if (!node) throw new Error('Missing page element #' + id)
  return node
}
export function canvasById(id: string) {
  const node = element(id)
  if (!(node instanceof HTMLCanvasElement)) throw new Error('Expected canvas #' + id)
  return node
}
export function context2d(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D unavailable')
  return context
}
