import { randomString } from '@/utils/helpers'

export type DrawingType = 'trendline' | 'horizontal' | 'rectangle'

/**
 * Anchor of a drawing on the chart (time in seconds, price in quote currency)
 */
export interface DrawingPoint {
  time: number
  price: number
}

export interface Drawing {
  id: string
  /** market the drawing belongs to (ex: BINANCE:btcusdt) */
  market: string
  type: DrawingType
  points: DrawingPoint[]
  color: string
  lineWidth: number
}

export const DRAWING_DEFAULT_COLOR = '#ffb300'
export const DRAWING_DEFAULT_LINE_WIDTH = 2

/**
 * Number of anchor points required by each drawing type
 */
export const DRAWING_POINTS_COUNT: { [type in DrawingType]: number } = {
  trendline: 2,
  horizontal: 1,
  rectangle: 2
}

export const DRAWING_LABELS: { [type in DrawingType]: string } = {
  trendline: 'Trend line',
  horizontal: 'Horizontal line',
  rectangle: 'Rectangle'
}

export function createDrawingId() {
  return 'd' + Date.now().toString(36) + randomString(4)
}

export function createDrawing(
  type: DrawingType,
  market: string,
  points: DrawingPoint[]
): Drawing {
  return {
    id: createDrawingId(),
    market,
    type,
    points,
    color: DRAWING_DEFAULT_COLOR,
    lineWidth: DRAWING_DEFAULT_LINE_WIDTH
  }
}

/**
 * Pixel position of a drawing point, relative to the plot area
 */
export interface Pixel {
  x: number
  y: number
}

/**
 * Squared distance between two pixels
 */
export function pixelDistance(a: Pixel, b: Pixel) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}
