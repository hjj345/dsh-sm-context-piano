import type { PianoSettings } from '../core/config.ts'

const RAIL_WIDTH = 58
const EDGE = 16

export function railLeftOf(contentLeft: number, rootLeft = 0): number {
  const flowLeft = contentLeft - rootLeft
  const gap = Math.max(EDGE, Math.min(flowLeft - 108, 24))
  return Math.max(EDGE, flowLeft - RAIL_WIDTH - gap)
}

/** All coordinates are viewport-relative, like the fixed overlay. */
export function measureRail(
  port: DOMRect,
  composer: DOMRect | undefined,
  contentLeft: number,
  config: PianoSettings,
) {
  const top = Math.max(0, port.top)
  const left = Math.max(0, port.left)
  const right = Math.min(window.innerWidth, port.right)
  let bottom = Math.min(window.innerHeight, port.bottom)
  if (composer && composer.height > 0 && composer.right > left && composer.left < right && composer.bottom > top) {
    bottom = Math.min(bottom, composer.top)
  }
  const available = bottom - top - 2 * EDGE
  if (!(port.width > 0 && port.height > 0 && available >= config.keyHeight
    && contentLeft <= right && contentLeft - left >= RAIL_WIDTH + 2 * EDGE)) return null

  const count = Math.min(config.maxVisible, 1 + Math.floor((available - config.keyHeight) / config.keyGap))
  return {
    count,
    left: left + railLeftOf(contentLeft, left),
    center: (top + bottom) / 2,
    height: (count - 1) * config.keyGap + config.keyHeight,
  }
}
