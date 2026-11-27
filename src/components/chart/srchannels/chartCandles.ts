import { Candle } from './srChannels'

export interface TimedCandle extends Candle {
  /** real timestamp (seconds, without the timezone offset) */
  time: number
}

/**
 * The chart cache keeps ONE BAR PER MARKET and per timestamp (aggr merges them
 * afterwards, see the avg_ohlc function). This does the same : the candles
 * you actually see on the chart.
 *
 * - open/high/low/close are averaged over the markets that have a bar at
 *   that time
 * - classic aggr printing : the open of a candle is the previous close
 *
 * @param chunks chart.chartCache.chunks
 * @param bucket optional timeframe (seconds) to regroup the candles into (0 = none)
 */
export function collectChartCandles(chunks: any[], bucket = 0): TimedCandle[] {
  const candles: TimedCandle[] = []

  let time = null
  let count = 0
  let open = 0
  let high = 0
  let low = 0
  let close = 0
  let previousClose: number | null = null

  const flush = () => {
    if (time === null || !count) {
      return
    }

    const o = previousClose !== null ? previousClose : open / count
    const c = close / count

    candles.push({
      time,
      open: o,
      high: Math.max(o, high / count),
      low: Math.min(o, low / count),
      close: c
    })
    previousClose = c
  }

  for (const chunk of chunks) {
    for (const bar of chunk.bars) {
      if (
        !bar ||
        bar.empty ||
        bar.open === null ||
        !isFinite(bar.open) ||
        !isFinite(bar.high) ||
        !isFinite(bar.low) ||
        !isFinite(bar.close)
      ) {
        continue
      }

      if (bar.time !== time) {
        flush()
        time = bar.time
        count = 0
        open = high = low = close = 0
      }

      open += bar.open
      high += bar.high
      low += bar.low
      close += bar.close
      count++
    }
  }

  flush()

  if (!bucket) {
    return candles
  }

  const grouped: TimedCandle[] = []

  for (const candle of candles) {
    const start = Math.floor(candle.time / bucket) * bucket
    const last = grouped[grouped.length - 1]

    if (last && last.time === start) {
      last.high = Math.max(last.high, candle.high)
      last.low = Math.min(last.low, candle.low)
      last.close = candle.close
    } else {
      grouped.push({ ...candle, time: start })
    }
  }

  return grouped
}
