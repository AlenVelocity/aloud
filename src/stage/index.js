// The one place a stage is chosen. A stage is anything with make(song) -> {draw(ctx, width, height, seconds), dur}.
// A finished film can stand in for one: a web page with window.app = {seek(t), play(), stop(), t, dur}. See film.js.
import { make, forget } from './fold/index.js'
export const stageFor = make
export { forget }
