/**
 * Support / Resistance channels (port of the "SR Channels" Pine script,
 * itself based on LonesomeTheBlue's "Support Resistance Channels").
 *
 * Pure maths : give it the candles, get the channels as they would be drawn
 * on the last bar by the Pine script.
 *
 * Note : the Pine script given by the user forgot one line when sorting the
 * channels by strength (`array.set(stren, x, tmp)`). Here the sort is done
 * correctly (strongest first), as in the original indicator.
 */

export interface Candle {
  open: number
  high: number
  low: number
  close: number
}

export interface SrSettings {
  /** pivot period (bars on each side) */
  prd: number
  /** source of the pivots */
  source: 'High/Low' | 'Close/Open'
  /** maximum channel width, % of the highest-lowest range of the last 300 bars */
  channelWidth: number
  /** minimum strength (x20 internally) */
  minStrength: number
  /** maximum number of channels shown */
  maxChannels: number
  /** how many bars back pivots and touches are considered */
  loopback: number
  /** only the last N candles are used (speed) */
  barsLimit: number
}

export const DEFAULT_SR_SETTINGS: SrSettings = {
  prd: 10,
  source: 'High/Low',
  channelWidth: 5,
  minStrength: 1,
  maxChannels: 6,
  loopback: 290,
  barsLimit: 1500
}

export interface SrChannel {
  high: number
  low: number
  strength: number
}

interface Pivot {
  value: number
  /** index of the bar where the pivot was CONFIRMED (prd bars after it) */
  loc: number
}

/**
 * ta.pivothigh / ta.pivotlow : value at bar (i - prd) when it is the extreme of
 * the prd bars on each side
 */
function pivotAt(
  values: number[],
  i: number,
  prd: number,
  high: boolean
): number | null {
  const center = i - prd

  if (center - prd < 0) {
    return null
  }

  const value = values[center]

  for (let k = center - prd; k <= center + prd; k++) {
    if (k === center) {
      continue
    }

    // strictly better on the left, ties allowed on the right
    const other = values[k]

    if (high) {
      if (k < center ? other >= value : other > value) {
        return null
      }
    } else if (k < center ? other <= value : other < value) {
      return null
    }
  }

  return value
}

export function computeSrChannels(
  allCandles: Candle[],
  partial: Partial<SrSettings> = {}
): SrChannel[] {
  const settings = { ...DEFAULT_SR_SETTINGS, ...partial }
  const candles =
    allCandles.length > settings.barsLimit
      ? allCandles.slice(allCandles.length - settings.barsLimit)
      : allCandles
  const { prd, loopback } = settings
  const count = candles.length

  if (count < prd * 2 + 2) {
    return []
  }

  const src1 = candles.map(c =>
    settings.source === 'High/Low' ? c.high : Math.max(c.close, c.open)
  )
  const src2 = candles.map(c =>
    settings.source === 'High/Low' ? c.low : Math.min(c.close, c.open)
  )

  // pivots in the order they are confirmed
  const pivots: Pivot[] = []
  let lastEvent = -1

  for (let i = prd * 2; i < count; i++) {
    const ph = pivotAt(src1, i, prd, true)
    const pl = pivotAt(src2, i, prd, false)

    if (ph !== null || pl !== null) {
      // Pine : bool(ph) ? ph : pl
      pivots.push({ value: ph !== null ? ph : (pl as number), loc: i })
      lastEvent = i
    }
  }

  if (lastEvent < 0) {
    return []
  }

  // the channels are recomputed at each pivot event : only the last one counts
  const bar = lastEvent
  const recent = pivots
    .filter(p => bar - p.loc <= loopback)
    .reverse() // newest first, like array.unshift
  const size = recent.length

  if (!size) {
    return []
  }

  // channel width : highest / lowest of the last 300 bars (at `bar`)
  let highest = -Infinity
  let lowest = Infinity

  for (let k = Math.max(0, bar - 299); k <= bar; k++) {
    highest = Math.max(highest, candles[k].high)
    lowest = Math.min(lowest, candles[k].low)
  }

  const cwidth = ((highest - lowest) * settings.channelWidth) / 100

  // supres : [strength, hi, lo] per pivot
  const supres: number[] = []

  for (let x = 0; x < size; x++) {
    let lo = recent[x].value
    let hi = lo
    let numpp = 0

    for (let y = 0; y < size; y++) {
      const cpp = recent[y].value
      const width = cpp <= hi ? hi - cpp : cpp - lo

      if (width <= cwidth) {
        if (cpp <= hi) {
          lo = Math.min(lo, cpp)
        } else {
          hi = Math.max(hi, cpp)
        }

        numpp += 20
      }
    }

    supres.push(numpp, hi, lo)
  }

  // touches of each zone by the candles (every 2 bars, like the script)
  for (let x = 0; x < size; x++) {
    const h = supres[x * 3 + 1]
    const l = supres[x * 3 + 2]
    let s = 0

    for (let y = 0; y <= loopback; y += 2) {
      const index = bar - y

      if (index < 0) {
        break
      }

      const high = candles[index].high
      const low = candles[index].low

      if ((high <= h && high >= l) || (low <= h && low >= l)) {
        s += 2
      }
    }

    supres[x * 3] += s
  }

  // pick the strongest zones, removing the ones that overlap
  const levels: number[] = new Array(20).fill(0)
  const strengths: number[] = new Array(10).fill(0)
  let found = 0

  for (let x = 0; x < size; x++) {
    let best = -1
    let bestIndex = -1

    for (let y = 0; y < size; y++) {
      const value = supres[y * 3]

      if (value > best && value >= settings.minStrength * 20) {
        best = value
        bestIndex = y
      }
    }

    if (bestIndex >= 0) {
      const hh = supres[bestIndex * 3 + 1]
      const ll = supres[bestIndex * 3 + 2]

      levels[found * 2] = hh
      levels[found * 2 + 1] = ll
      strengths[found] = supres[bestIndex * 3]

      for (let y = 0; y < size; y++) {
        const yh = supres[y * 3 + 1]
        const yl = supres[y * 3 + 2]

        if ((yh <= hh && yh >= ll) || (yl <= hh && yl >= ll)) {
          supres[y * 3] = -1
        }
      }

      found++

      if (found >= 10) {
        break
      }
    }
  }

  // strongest first
  for (let x = 0; x < 9; x++) {
    for (let y = x + 1; y < 10; y++) {
      if (strengths[y] > strengths[x]) {
        const s = strengths[y]

        strengths[y] = strengths[x]
        strengths[x] = s

        for (let k = 0; k < 2; k++) {
          const t = levels[y * 2 + k]

          levels[y * 2 + k] = levels[x * 2 + k]
          levels[x * 2 + k] = t
        }
      }
    }
  }

  const channels: SrChannel[] = []
  const shown = Math.min(10, Math.max(1, settings.maxChannels))

  for (let x = 0; x < shown; x++) {
    if (levels[x * 2] !== 0) {
      channels.push({
        high: levels[x * 2],
        low: levels[x * 2 + 1],
        strength: strengths[x]
      })
    }
  }

  return channels
}

/**
 * Same color rule as the script : resistance above the price, support below,
 * "inside" when the price is in the channel
 */
export function channelKind(
  channel: SrChannel,
  close: number
): 'resistance' | 'support' | 'inside' {
  if (channel.low > close && channel.high > close) {
    return 'resistance'
  }

  if (channel.low < close && channel.high < close) {
    return 'support'
  }

  return 'inside'
}
