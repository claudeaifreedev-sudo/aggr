/**
 * Position simulator maths (isolated margin, no real order is ever sent).
 *
 * Rough OKX-like model (isolated, one-way) :
 * - size (notional) = margin x leverage
 * - liquidation happens when the remaining margin only covers the maintenance
 *   margin + the closing fee, so it comes a bit BEFORE the "whole margin lost"
 *   price :
 *     long  : entry x (1 - 1/leverage) / (1 - m)
 *     short : entry x (1 + 1/leverage) / (1 + m)
 *   with m = maintenance margin rate + taker fee (see DEFAULT_MAINTENANCE)
 * - funding, tiered margin rates (big sizes) and mark price are ignored
 */

export type PositionSide = 'buy' | 'sell'

/**
 * Maintenance margin rate (0.5%) + closing taker fee (0.05%).
 * That is roughly OKX's first tier for BTC / ETH : on other symbols the real
 * rate can be higher, change it here (or per setup with `maintenance`)
 */
export const DEFAULT_MAINTENANCE = 0.0055

/** share of the entry -> liquidation distance after which we warn */
export const DANGER_RATIO = 0.7

export interface PositionSetup {
  side: PositionSide
  leverage: number
  /** money engaged (in USDT / USDC, no conversion) */
  margin: number
  entry: number
  /** maintenance rate + fee (fraction, 0.0055 = 0.55%) */
  maintenance?: number
}

export interface PositionEvaluation {
  /** notional size = margin x leverage */
  size: number
  /** size in base currency */
  quantity: number
  /** price move since entry, in % (signed, not depending on the side) */
  pricePct: number
  /** profit / loss in margin currency (a liquidated isolated position can't lose more than its margin) */
  pnl: number
  /** profit / loss in % of the margin */
  roe: number
  /** true when the price reached the liquidation price */
  liquidated: boolean
  /** 0 = at entry (or in profit), 1 = at liquidation price */
  dangerRatio: number
  /** true when the price is in the danger zone (>= DANGER_RATIO of the way to liquidation) */
  danger: boolean
  /** margin to add so the position still survives at this price (0 when it is not needed) */
  extraMargin: number
  /** leverage once extraMargin is added */
  effectiveLeverage: number
}

export function direction(side: PositionSide): 1 | -1 {
  return side === 'buy' ? 1 : -1
}

function rate(setup: PositionSetup): number {
  const value = setup.maintenance

  return typeof value === 'number' && value >= 0 && value < 0.5
    ? value
    : DEFAULT_MAINTENANCE
}

/**
 * Liquidation price (optionally with some extra margin added)
 */
export function liquidationPrice(setup: PositionSetup, extraMargin = 0): number {
  const size = setup.margin * setup.leverage
  const margin = setup.margin + extraMargin
  const m = rate(setup)

  if (setup.side === 'buy') {
    return Math.max(0, (setup.entry * (1 - margin / size)) / (1 - m))
  }

  return (setup.entry * (1 + margin / size)) / (1 + m)
}

/**
 * Distance entry -> liquidation in % (negative for a buy, positive for a sell)
 */
export function liquidationPct(setup: PositionSetup): number {
  return (liquidationPrice(setup) / setup.entry - 1) * 100
}

/**
 * Total margin needed so that the liquidation price is exactly `price`
 */
export function marginForLiquidationAt(
  setup: PositionSetup,
  price: number
): number {
  const size = setup.margin * setup.leverage
  const m = rate(setup)

  if (setup.side === 'buy') {
    return size * (1 - (price * (1 - m)) / setup.entry)
  }

  return size * ((price * (1 + m)) / setup.entry - 1)
}

export function evaluate(
  setup: PositionSetup,
  price: number
): PositionEvaluation {
  const size = setup.margin * setup.leverage
  const dir = direction(setup.side)
  const move = price / setup.entry - 1
  const rawPnl = size * dir * move
  const liq = liquidationPrice(setup)
  // 0 = entry, 1 = liquidation price (negative when in profit)
  const ratio = (setup.entry - price) / (setup.entry - liq || 1)
  // tolerance : float maths at the exact liquidation price
  const liquidated = ratio >= 1 - 1e-9
  const pnl = liquidated ? -setup.margin : rawPnl
  const extraMargin = liquidated
    ? Math.max(0, marginForLiquidationAt(setup, price) - setup.margin)
    : 0

  return {
    size,
    quantity: size / setup.entry,
    pricePct: move * 100,
    pnl,
    roe: (pnl / setup.margin) * 100,
    liquidated,
    dangerRatio: Math.max(0, ratio),
    danger: ratio >= DANGER_RATIO,
    extraMargin,
    effectiveLeverage: size / (setup.margin + extraMargin)
  }
}

/**
 * Percent between a price and a reference price (ex: last price)
 */
export function percentFrom(price: number, reference: number): number {
  return reference ? (price / reference - 1) * 100 : 0
}

/**
 * Keep user inputs in a sane range
 */
export function sanitizeLeverage(value: any, fallback = 10): number {
  const leverage = Math.round(+value * 100) / 100

  return isFinite(leverage) && leverage >= 1 ? Math.min(leverage, 1000) : fallback
}

export function sanitizeMargin(value: any, fallback = 100): number {
  const margin = +value

  return isFinite(margin) && margin > 0 ? margin : fallback
}
