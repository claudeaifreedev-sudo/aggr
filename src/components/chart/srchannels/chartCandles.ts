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
 * @param filters chart.marketsFilters : only the ACTIVE markets are used, like the chart does
 */
export function collectChartCandles(
  chunks: any[],
  bucket = 0,
  filters?: { [market: string]: boolean }
): TimedCandle[] {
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

      // market filtered out of the chart (disabled, excluded ...)
      if (filters && !filters[bar.exchange + ':' + bar.pair]) {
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

  return bucket ? groupCandles(candles, bucket) : candles
}

/**
 * Regroup candles into bigger ones (bucket in seconds)
 */
export function groupCandles(
  candles: TimedCandle[],
  bucket: number
): TimedCandle[] {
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

const displayedCache = new WeakMap<object, { at: number; list: TimedCandle[] }>()
let warned = false

/**
 * The candles AS DRAWN by the chart : read from the price series itself
 * (aggr computes them with its own rules : active markets only, avg_ohlc ...).
 * When the series can't be read, falls back on rebuilding them from the cache.
 *
 * @param chart chart controller
 * @param maxAge the list is cached this long (ms)
 */
export function getDisplayedCandles(chart: any, maxAge = 500): TimedCandle[] {
  const now = Date.now()
  const hit = displayedCache.get(chart)

  if (hit && now - hit.at < maxAge) {
    return hit.list
  }

  let list: TimedCandle[] | null = null

  try {
    const api = chart.getPriceApi()

    if (api && typeof api.data === 'function') {
      const data = api.data()
      const offset = chart.timezoneOffset || 0

      if (data && data.length && typeof data[0].open !== 'undefined') {
        list = []

        for (const point of data) {
          if (
            typeof point.open === 'number' &&
            isFinite(point.high) &&
            isFinite(point.low) &&
            isFinite(point.close)
          ) {
            list.push({
              time: +point.time - offset,
              open: point.open,
              high: point.high,
              low: point.low,
              close: point.close
            })
          }
        }
      }
    }
  } catch (error) {
    list = null
  }

  if (!list) {
    if (!warned) {
      warned = true
      console.warn(
        '[aggr-sim] price series data() unavailable : candles rebuilt from the cache (can differ slightly from the chart)'
      )
    }

    list = collectChartCandles(chart.chartCache.chunks, 0, chart.marketsFilters)
  }

  displayedCache.set(chart, { at: now, list })

  return list
}
