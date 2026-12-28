export function element(id: string) {
  const node = document.getElementById(id)
  if (!node) throw new Error('Missing page element #' + id)
  return node
}

export function context2d(canvas: HTMLCanvasElement, options?: CanvasRenderingContext2DSettings) {
  const context = canvas.getContext('2d', options)
  if (!context) throw new Error('Canvas 2D unavailable')
  return context
}
