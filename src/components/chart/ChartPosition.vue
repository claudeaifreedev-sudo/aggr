<template>
  <div class="chart-position" :style="rootStyle">
    <!-- fixed bar : side / leverage / margin / TP / SL -->
    <div class="chart-position__bar" @mousedown.stop @dblclick.stop>
      <button
        type="button"
        class="chart-position__btn"
        :class="enabled && '-on'"
        title="Activer / désactiver le simulateur de position"
        @click="toggleEnabled"
      >
        Sim
      </button>

      <template v-if="enabled">
        <button
          type="button"
          class="chart-position__btn -buy"
          :class="side === 'buy' && '-active'"
          @click="setSide('buy')"
        >
          Achat
        </button>
        <button
          type="button"
          class="chart-position__btn -sell"
          :class="side === 'sell' && '-active'"
          @click="setSide('sell')"
        >
          Vente
        </button>

        <label class="chart-position__field" title="Levier">
          ×
          <input
            type="number"
            min="1"
            step="1"
            :value="leverage"
            @change="onLeverageChange"
            @keydown.stop
          />
        </label>

        <label class="chart-position__field" title="Marge engagée">
          <input
            type="number"
            min="0"
            step="any"
            class="-wide"
            :value="margin"
            @change="onMarginChange"
            @keydown.stop
          />
          <select :value="currency" @change="onCurrencyChange" @keydown.stop>
            <option value="USDT">USDT</option>
            <option value="USDC">USDC</option>
          </select>
        </label>

        <span class="chart-position__tag">Isolée</span>

        <button
          type="button"
          class="chart-position__btn -tp"
          :class="armed === 'tp' && '-active'"
          title="Armer un TP, puis double-clic sur le graphique (touche T)"
          @click="arm('tp')"
        >
          TP
        </button>
        <button
          type="button"
          class="chart-position__btn -sl"
          :class="armed === 'sl' && '-active'"
          title="Armer un SL, puis double-clic sur le graphique (touche S)"
          @click="arm('sl')"
        >
          SL
        </button>
        <button
          v-if="position"
          type="button"
          class="chart-position__btn"
          title="Annuler la position (Échap)"
          @click="clearPosition"
        >
          ✕
        </button>
        <span v-if="notice" class="chart-position__notice">{{ notice }}</span>
      </template>
    </div>

    <!-- plot area : lines + tooltip -->
    <div class="chart-position__plot" :style="plotStyle">
      <template v-if="enabled && !disabled">
        <div
          v-for="line in lines"
          :key="line.key"
          class="chart-position__line"
          :class="line.dashed && '-dashed'"
          :style="{ top: line.y + 'px', color: line.color }"
        >
          <span class="chart-position__label">{{ line.label }}</span>
        </div>
      </template>

      <div v-if="tooltip" class="chart-position__tooltip" :style="tooltipStyle">
        <div
          v-for="(row, index) in tooltip"
          :key="index"
          class="chart-position__row"
          :class="row.cls"
        >
          {{ row.text }}
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'

import Chart from './chart'
import { formatMarketPrice } from '@/services/productsService'
import {
  PositionSetup,
  PositionSide,
  evaluate,
  liquidationPct,
  liquidationPrice,
  percentFrom,
  sanitizeLeverage,
  sanitizeMargin
} from './position/positionMath'

/**
 * Mouse gestures (everything that could conflict with the chart is here,
 * so it is easy to change)
 *
 * - double click (left)  : place / move the entry (or the armed TP / SL)
 * - T / S keys           : arm a take profit / a stop loss
 * - Escape               : disarm, then cancel the position
 * - right click is NOT used : aggr already uses it for price alerts
 */
const GESTURES = {
  place: 'dblclick',
  armTakeProfitKey: 't',
  armStopLossKey: 's',
  cancelKey: 'escape'
}

const SETTINGS_KEY = 'aggr-position-simulator'

const COLORS = {
  entry: '#4aa3ff',
  liquidation: '#ff9800',
  takeProfit: '#00c853',
  stopLoss: '#ff1744'
}

interface Frame {
  left: number
  top: number
  width: number
  height: number
}

interface Position {
  market: string
  side: PositionSide
  leverage: number
  margin: number
  currency: string
  entry: number
  tp: number | null
  sl: number | null
}

interface Cursor {
  inside: boolean
  x: number
  y: number
  price: number
  last: number
}

interface RenderedLine {
  key: string
  y: number
  color: string
  dashed: boolean
  label: string
}

interface TooltipRow {
  text: string
  cls?: string
}

@Component({
  name: 'ChartPosition'
})
export default class ChartPosition extends Vue {
  @Prop({ type: String, required: true }) paneId!: string
  /** function returning the chart controller (not reactive on purpose) */
  @Prop({ type: Function, required: true }) getChart!: () => Chart
  /** true while another tool (drawing) owns the mouse */
  @Prop({ type: Boolean, default: false }) disabled!: boolean

  enabled = true
  side: PositionSide = 'buy'
  leverage = 10
  margin = 100
  currency = 'USDT'

  position: Position | null = null
  armed: 'tp' | 'sl' | null = null
  notice = ''

  cursor: Cursor = { inside: false, x: 0, y: 0, price: 0, last: 0 }
  lines: RenderedLine[] = []
  root: Frame = { left: 0, top: 0, width: 0, height: 0 }
  plot: Frame = { left: 0, top: 0, width: 0, height: 0 }

  private raf = 0
  private signature = ''
  private boundEl: HTMLElement
  private noticeTimeout: number

  // ---------------------------------------------------------------------
  // lifecycle
  // ---------------------------------------------------------------------

  created() {
    this.loadSettings()
  }

  mounted() {
    this.raf = requestAnimationFrame(this.tick)
    window.addEventListener('keydown', this.onKeyDown)
  }

  beforeDestroy() {
    cancelAnimationFrame(this.raf)
    window.removeEventListener('keydown', this.onKeyDown)
    window.clearTimeout(this.noticeTimeout)
    this.unbind()
  }

  @Watch('disabled')
  onDisabledChanged() {
    this.armed = null
    this.cursor = { ...this.cursor, inside: false }
  }

  // ---------------------------------------------------------------------
  // settings
  // ---------------------------------------------------------------------

  loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY))

      if (!saved) {
        return
      }

      this.enabled = saved.enabled !== false
      this.side = saved.side === 'sell' ? 'sell' : 'buy'
      this.leverage = sanitizeLeverage(saved.leverage, 10)
      this.margin = sanitizeMargin(saved.margin, 100)
      this.currency = saved.currency === 'USDC' ? 'USDC' : 'USDT'
    } catch (error) {
      // storage unavailable : defaults
    }
  }

  saveSettings() {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          enabled: this.enabled,
          side: this.side,
          leverage: this.leverage,
          margin: this.margin,
          currency: this.currency
        })
      )
    } catch (error) {
      // storage unavailable : not persisted
    }
  }

  toggleEnabled() {
    this.enabled = !this.enabled
    this.armed = null
    this.saveSettings()
  }

  setSide(side: PositionSide) {
    this.side = side
    this.saveSettings()
  }

  onLeverageChange(event: Event) {
    this.leverage = sanitizeLeverage((event.target as HTMLInputElement).value, this.leverage)
    ;(event.target as HTMLInputElement).value = String(this.leverage)
    this.saveSettings()
  }

  onMarginChange(event: Event) {
    this.margin = sanitizeMargin((event.target as HTMLInputElement).value, this.margin)
    ;(event.target as HTMLInputElement).value = String(this.margin)
    this.saveSettings()
  }

  onCurrencyChange(event: Event) {
    this.currency = (event.target as HTMLSelectElement).value === 'USDC' ? 'USDC' : 'USDT'
    this.saveSettings()
  }

  // ---------------------------------------------------------------------
  // styles / computed
  // ---------------------------------------------------------------------

  get rootStyle() {
    return {
      top: this.root.top + 'px',
      left: this.root.left + 'px',
      width: this.root.width + 'px',
      height: this.root.height + 'px'
    }
  }

  get plotStyle() {
    return {
      top: this.plot.top + 'px',
      left: this.plot.left + 'px',
      width: this.plot.width + 'px',
      height: this.plot.height + 'px'
    }
  }

  get tooltipStyle() {
    const flipX = this.cursor.x > this.plot.width - 280
    const flipY = this.cursor.y > this.plot.height - 170

    return {
      left: (flipX ? this.cursor.x - 272 : this.cursor.x + 16) + 'px',
      top: (flipY ? this.cursor.y - 150 : this.cursor.y + 16) + 'px'
    }
  }

  /**
   * Lines of text shown next to the mouse
   */
  get tooltip(): TooltipRow[] | null {
    const cursor = this.cursor

    if (!this.enabled || this.disabled || !cursor.inside || !cursor.price) {
      return null
    }

    const price = cursor.price
    const rows: TooltipRow[] = [
      {
        text: `${this.fmtPrice(price)}   ${this.fmtPct(
          percentFrom(price, cursor.last)
        )} vs prix actuel`,
        cls: '-title'
      }
    ]
    const position = this.position

    if (!position) {
      const setup = this.currentSetup(price)

      rows.push({
        text: `${this.sideLabel(setup.side)} ×${setup.leverage} · isolée · ${this.fmtNumber(
          setup.margin
        )} ${this.currency}`
      })
      rows.push({
        text: `Taille ${this.fmtNumber(setup.margin * setup.leverage)} ${this.currency}`
      })
      rows.push({
        text: `Liquidation si entrée ici : ${this.fmtPrice(
          liquidationPrice(setup)
        )} (${this.fmtPct(liquidationPct(setup))})`,
        cls: '-warn'
      })
      rows.push({ text: 'Double-clic : placer l’ordre ici', cls: '-hint' })

      return rows
    }

    const setup = this.setupOf(position)
    const result = evaluate(setup, price)
    const tone = result.pnl >= 0 ? '-up' : '-down'

    if (this.armed) {
      rows.push({
        text: `${this.armed.toUpperCase()} ici : ${this.fmtMoney(result.pnl)} ${
          position.currency
        } (${this.fmtPct(result.roe)} de la marge)`,
        cls: tone
      })
      rows.push({
        text: `Double-clic : placer le ${this.armed.toUpperCase()} ici`,
        cls: '-hint'
      })

      return rows
    }

    rows.push({
      text: `P&L ${this.fmtMoney(result.pnl)} ${position.currency} (${this.fmtPct(
        result.roe
      )} de la marge)`,
      cls: tone
    })
    rows.push({ text: `Écart de prix vs entrée ${this.fmtPct(result.pricePct)}` })
    rows.push({
      text: `Liquidation ${this.fmtPrice(liquidationPrice(setup))} (${this.fmtPct(
        liquidationPct(setup)
      )} de l’entrée)`,
      cls: '-warn'
    })

    if (result.liquidated) {
      rows.push({
        text: `LIQUIDÉ : marge perdue (−${this.fmtNumber(position.margin)} ${position.currency})`,
        cls: '-down'
      })
      rows.push({
        text: `Ajouter ≥ ${this.fmtNumber(result.extraMargin)} ${
          position.currency
        } pour tenir jusqu’ici (levier ×${this.fmtNumber(result.effectiveLeverage)})`,
        cls: '-warn'
      })
    }

    rows.push({ text: 'Double-clic : déplacer l’entrée ici', cls: '-hint' })

    return rows
  }

  // ---------------------------------------------------------------------
  // formatting
  // ---------------------------------------------------------------------

  fmtPrice(price: number): string {
    const chart = this.getChart()
    const formatted = chart ? formatMarketPrice(price, chart.mainIndex) : price

    if (typeof formatted === 'string') {
      return formatted
    }

    return price >= 100 ? price.toFixed(2) : price >= 1 ? price.toFixed(4) : price.toFixed(6)
  }

  fmtNumber(value: number, digits = 2): string {
    return value.toLocaleString('fr-FR', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    })
  }

  fmtPct(value: number): string {
    return (value >= 0 ? '+' : '−') + Math.abs(value).toFixed(2) + '%'
  }

  fmtMoney(value: number): string {
    return (value >= 0 ? '+' : '−') + this.fmtNumber(Math.abs(value))
  }

  sideLabel(side: PositionSide): string {
    return side === 'buy' ? 'ACHAT' : 'VENTE'
  }

  // ---------------------------------------------------------------------
  // position model
  // ---------------------------------------------------------------------

  /**
   * Setup built from the bar (used before an entry is placed)
   */
  currentSetup(entry: number): PositionSetup {
    return {
      side: this.side,
      leverage: sanitizeLeverage(this.leverage, 10),
      margin: sanitizeMargin(this.margin, 100),
      entry
    }
  }

  setupOf(position: Position): PositionSetup {
    return {
      side: position.side,
      leverage: position.leverage,
      margin: position.margin,
      entry: position.entry
    }
  }

  /**
   * Entry : validated by a double click, replaces the previous one
   * (the bar settings are copied : changing them later doesn't alter it)
   */
  placeEntry(price: number) {
    const chart = this.getChart()

    this.position = {
      market: chart.mainIndex,
      side: this.side,
      leverage: sanitizeLeverage(this.leverage, 10),
      margin: sanitizeMargin(this.margin, 100),
      currency: this.currency,
      entry: this.roundPrice(price),
      tp: null,
      sl: null
    }
    this.armed = null
  }

  placeTarget(kind: 'tp' | 'sl', price: number) {
    if (!this.position) {
      return
    }

    this.position = { ...this.position, [kind]: this.roundPrice(price) }
    this.armed = null
  }

  roundPrice(price: number): number {
    const rounded = +this.fmtPrice(price)

    return isFinite(rounded) && rounded > 0 ? rounded : price
  }

  clearPosition() {
    this.position = null
    this.armed = null
  }

  arm(kind: 'tp' | 'sl') {
    if (!this.position) {
      this.showNotice('Place d’abord l’entrée (double-clic sur le graphique)')
      return
    }

    this.armed = this.armed === kind ? null : kind
  }

  showNotice(text: string) {
    this.notice = text
    window.clearTimeout(this.noticeTimeout)
    this.noticeTimeout = window.setTimeout(() => {
      this.notice = ''
    }, 3500)
  }

  // ---------------------------------------------------------------------
  // rendering loop (same approach as the drawings layer)
  // ---------------------------------------------------------------------

  tick() {
    this.raf = requestAnimationFrame(this.tick)
    this.refresh()
  }

  refresh() {
    const chart = this.getChart()

    if (!chart || !chart.chartInstance || !chart.chartElement) {
      return this.setFrame([], this.root, this.plot)
    }

    if (chart.chartElement !== this.boundEl) {
      this.bind(chart.chartElement)
    }

    const container = chart.chartElement
    const canvas = chart.getChartCanvas()
    const api = chart.getPriceApi()

    if (!canvas || !api) {
      return this.setFrame([], this.root, this.plot)
    }

    const root: Frame = {
      left: container.offsetLeft,
      top: container.offsetTop,
      width: container.offsetWidth,
      height: container.offsetHeight
    }
    const containerRect = container.getBoundingClientRect()
    const canvasRect = canvas.getBoundingClientRect()
    const plot: Frame = {
      left: Math.round(canvasRect.left - containerRect.left),
      top: Math.round(canvasRect.top - containerRect.top),
      width: Math.round(canvasRect.width),
      height: Math.round(canvasRect.height)
    }

    // the simulated position belongs to one market
    if (this.position && this.position.market !== chart.mainIndex) {
      this.clearPosition()
    }

    const lines: RenderedLine[] = []
    const position = this.position

    if (position && this.enabled) {
      const setup = this.setupOf(position)
      const add = (
        key: string,
        price: number,
        color: string,
        dashed: boolean,
        label: string
      ) => {
        const y = api.priceToCoordinate(price) as number | null

        if (y !== null && typeof y !== 'undefined') {
          lines.push({ key, y, color, dashed, label })
        }
      }

      add(
        'entry',
        position.entry,
        COLORS.entry,
        false,
        `${this.sideLabel(position.side)} ×${position.leverage} · ${this.fmtPrice(
          position.entry
        )} · ${this.fmtNumber(position.margin)} ${position.currency}`
      )

      const liquidation = liquidationPrice(setup)

      add(
        'liquidation',
        liquidation,
        COLORS.liquidation,
        true,
        `LIQ ${this.fmtPrice(liquidation)} (${this.fmtPct(liquidationPct(setup))})`
      )

      if (position.tp) {
        const result = evaluate(setup, position.tp)

        add(
          'tp',
          position.tp,
          COLORS.takeProfit,
          false,
          `TP ${this.fmtPrice(position.tp)} · ${this.fmtMoney(result.pnl)} ${
            position.currency
          } (${this.fmtPct(result.roe)})`
        )
      }

      if (position.sl) {
        const result = evaluate(setup, position.sl)

        add(
          'sl',
          position.sl,
          COLORS.stopLoss,
          false,
          `SL ${this.fmtPrice(position.sl)} · ${this.fmtMoney(result.pnl)} ${
            position.currency
          } (${this.fmtPct(result.roe)})`
        )
      }
    }

    this.setFrame(lines, root, plot)
  }

  setFrame(lines: RenderedLine[], root: Frame, plot: Frame) {
    const signature =
      [root.left, root.top, root.width, root.height].join(',') +
      '|' +
      [plot.left, plot.top, plot.width, plot.height].join(',') +
      '|' +
      lines
        .map(line => `${line.key}:${Math.round(line.y * 2) / 2}:${line.label}`)
        .join('#')

    if (signature === this.signature) {
      return
    }

    this.signature = signature
    this.lines = lines
    this.root = root
    this.plot = plot
  }

  // ---------------------------------------------------------------------
  // mouse / keyboard (listeners are passive : they never block the chart)
  // ---------------------------------------------------------------------

  bind(element: HTMLElement) {
    this.unbind()
    this.boundEl = element
    element.addEventListener('mousemove', this.onMouseMove, true)
    element.addEventListener('mouseleave', this.onMouseLeave, true)
    element.addEventListener(GESTURES.place, this.onPlace, true)
  }

  unbind() {
    if (!this.boundEl) {
      return
    }

    this.boundEl.removeEventListener('mousemove', this.onMouseMove, true)
    this.boundEl.removeEventListener('mouseleave', this.onMouseLeave, true)
    this.boundEl.removeEventListener(GESTURES.place, this.onPlace, true)
    this.boundEl = null
  }

  /**
   * Pointer position on the plot, converted to a price
   */
  readPointer(event: MouseEvent): Cursor | null {
    const chart = this.getChart()
    const canvas = chart && chart.getChartCanvas()
    const api = chart && chart.getPriceApi()

    if (!canvas || !api) {
      return null
    }

    const rect = canvas.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height
    const price = inside ? (api.coordinateToPrice(y) as number | null) : null

    return {
      inside: inside && typeof price === 'number' && price > 0,
      x,
      y,
      price: typeof price === 'number' ? price : 0,
      last: +chart.getPrice() || 0
    }
  }

  onMouseMove(event: MouseEvent) {
    if (!this.enabled || this.disabled) {
      return
    }

    const cursor = this.readPointer(event)

    if (cursor) {
      this.cursor = cursor
    }
  }

  onMouseLeave() {
    this.cursor = { ...this.cursor, inside: false }
  }

  onPlace(event: MouseEvent) {
    if (!this.enabled || this.disabled) {
      return
    }

    const cursor = this.readPointer(event)

    if (!cursor || !cursor.inside) {
      return
    }

    // a double click selects text : not wanted here
    event.preventDefault()

    if (window.getSelection) {
      window.getSelection().removeAllRanges()
    }

    if (this.armed) {
      this.placeTarget(this.armed, cursor.price)
    } else {
      this.placeEntry(cursor.price)
    }
  }

  onKeyDown(event: KeyboardEvent) {
    if (
      !this.enabled ||
      this.disabled ||
      !this.cursor.inside ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return
    }

    const target = event.target as HTMLElement

    if (
      target &&
      (/^(input|textarea|select)$/i.test(target.tagName) ||
        target.isContentEditable)
    ) {
      return
    }

    const key = event.key.toLowerCase()

    if (key === GESTURES.armTakeProfitKey) {
      this.arm('tp')
    } else if (key === GESTURES.armStopLossKey) {
      this.arm('sl')
    } else if (key === GESTURES.cancelKey) {
      if (this.armed) {
        this.armed = null
      } else {
        this.clearPosition()
      }
    }
  }
}
</script>

<style lang="scss" scoped>
.chart-position {
  position: absolute;
  z-index: 2;
  overflow: hidden;
  pointer-events: none;
  font-size: 12px;

  &__bar {
    position: absolute;
    top: 6px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 6px;
    border-radius: 4px;
    background: rgba(17, 20, 30, 0.88);
    color: #d8dce6;
    white-space: nowrap;
    pointer-events: auto;
    z-index: 3;
  }

  &__btn {
    padding: 2px 8px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 3px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;

    &.-on {
      border-color: #4aa3ff;
    }

    &.-buy.-active {
      background: #00a152;
      border-color: #00a152;
      color: #fff;
    }

    &.-sell.-active {
      background: #d50000;
      border-color: #d50000;
      color: #fff;
    }

    &.-tp {
      border-color: #00c853;
    }

    &.-sl {
      border-color: #ff1744;
    }

    &.-tp.-active {
      background: #00c853;
      color: #000;
    }

    &.-sl.-active {
      background: #ff1744;
      color: #fff;
    }
  }

  &__field {
    display: flex;
    align-items: center;
    gap: 2px;

    input,
    select {
      height: 22px;
      padding: 0 4px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.06);
      color: inherit;
      font: inherit;
    }

    input {
      width: 48px;

      &.-wide {
        width: 76px;
      }
    }
  }

  &__tag {
    padding: 0 4px;
    opacity: 0.7;
  }

  &__notice {
    margin-left: 4px;
    color: #ffb300;
  }

  &__plot {
    position: absolute;
    overflow: hidden;
    pointer-events: none;
  }

  &__line {
    position: absolute;
    left: 0;
    right: 0;
    height: 0;
    border-top: 1px solid currentColor;
    pointer-events: none;

    &.-dashed {
      border-top-style: dashed;
    }
  }

  &__label {
    position: absolute;
    right: 6px;
    bottom: 2px;
    padding: 1px 6px;
    border-radius: 3px;
    background: rgba(17, 20, 30, 0.85);
    color: currentColor;
    font-weight: 600;
    white-space: nowrap;
  }

  &__tooltip {
    position: absolute;
    min-width: 230px;
    max-width: 260px;
    padding: 6px 8px;
    border-radius: 4px;
    background: rgba(17, 20, 30, 0.92);
    color: #d8dce6;
    line-height: 1.45;
    pointer-events: none;
  }

  &__row {
    &.-title {
      font-weight: 700;
      color: #fff;
    }

    &.-up {
      color: #26d97f;
      font-weight: 700;
    }

    &.-down {
      color: #ff5252;
      font-weight: 700;
    }

    &.-warn {
      color: #ffb74d;
    }

    &.-hint {
      opacity: 0.6;
      font-size: 11px;
    }
  }
}
</style>
