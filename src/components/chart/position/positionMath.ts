/**
 * Position simulator maths (isolated margin, no real order is ever sent).
 *
 * Simple model used for now :
 * - size (notional) = margin x leverage
 * - the position is liquidated when the loss reaches the whole margin,
 *   so liquidation = entry x (1 -/+ 1 / leverage)
 * - fees, funding and maintenance margin are ignored
 */

export type PositionSide = 'buy' | 'sell'

export interface PositionSetup {
  side: PositionSide
  leverage: number
  /** money engaged (in USDT / USDC, no conversion) */
  margin: number
  entry: number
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
  /** margin to add so the position still survives at this price (0 when it is not needed) */
  extraMargin: number
  /** leverage once extraMargin is added */
  effectiveLeverage: number
}

export function direction(side: PositionSide): 1 | -1 {
  return side === 'buy' ? 1 : -1
}

/**
 * Price where the whole margin is lost
 */
export function liquidationPrice(setup: PositionSetup, extraMargin = 0): number {
  const size = setup.margin * setup.leverage
  const margin = setup.margin + extraMargin

  return Math.max(0, setup.entry * (1 - (direction(setup.side) * margin) / size))
}

/**
 * Distance entry -> liquidation in % (negative for a buy, positive for a sell)
 */
export function liquidationPct(setup: PositionSetup): number {
  return (liquidationPrice(setup) / setup.entry - 1) * 100
}

export function evaluate(
  setup: PositionSetup,
  price: number
): PositionEvaluation {
  const size = setup.margin * setup.leverage
  const move = price / setup.entry - 1
  const rawPnl = size * direction(setup.side) * move
  // tolerance : at the exact liquidation price floating point maths gives -99.99999999999997 instead of -100
  const liquidated = rawPnl <= -setup.margin * (1 - 1e-9)
  const pnl = liquidated ? -setup.margin : rawPnl
  const extraMargin = liquidated ? Math.max(0, -rawPnl - setup.margin) : 0

  return {
    size,
    quantity: size / setup.entry,
    pricePct: move * 100,
    pnl,
    roe: (pnl / setup.margin) * 100,
    liquidated,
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
