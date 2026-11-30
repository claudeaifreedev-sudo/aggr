<template>
  <div class="chart-ext" :style="rootStyle">
    <div class="chart-ext__plot" :style="plotStyle">
      <template v-if="enabled">
        <template v-for="mark in marks">
          <div
            v-if="mark.level"
            :key="mark.key"
            class="chart-ext__level"
            :style="{ top: mark.y + 'px', color: mark.color }"
          >
            <span class="chart-ext__value -level" :class="mark.below && '-below'">
              {{ mark.label }}
            </span>
          </div>
          <div
            v-else
            :key="mark.key"
            class="chart-ext__mark"
            :style="{ top: mark.y + 'px', left: mark.x + 'px', color: mark.color }"
          >
            <span class="chart-ext__tick"></span>
            <span class="chart-ext__value" :class="mark.below && '-below'">
              {{ mark.label }}
            </span>
          </div>
        </template>
      </template>

      <div class="chart-ext__controls" @mousedown.stop @dblclick.stop>
        <button
          type="button"
          class="chart-ext__btn"
          :class="enabled && '-on'"
          title="Plus haut / plus bas de l’écran (petit trait + valeur)"
          @click="toggle"
        >
          H/L
        </button>
        <template v-if="enabled">
          <label class="chart-ext__pct" title="Niveaux en pointillé : plus haut − x % et plus bas + x %">
            <input type="checkbox" v-model="showPct" @change="save" />
            ±
            <input
              type="number"
              min="0.1"
              step="0.1"
              :value="pct"
              @change="onPctChange"
              @keydown.stop
            />
            %
          </label>
        </template>

        <button
          type="button"
          class="chart-ext__btn -fit"
          :class="fitLocked && '-on'"
          title="Ajuste les bougies : largeur = durée (ou nombre de bougies) affichée, hauteur = écart haut-bas en % du prix, centré sur le dernier prix"
          @click="applyFit"
        >
          Ajuster
        </button>
        <label
          class="chart-ext__pct"
          title="Largeur : durée (ou nombre de bougies) visible à l’écran"
        >
          <input
            type="number"
            min="1"
            step="1"
            :value="fitValue"
            @change="onFitValueChange"
            @keydown.stop
          />
          <select :value="fitUnit" @change="onFitUnitChange" @keydown.stop>
            <option value="bars">bougies</option>
            <option value="min">min</option>
            <option value="h">h</option>
            <option value="d">j</option>
          </select>
        </label>
        <label
          class="chart-ext__pct"
          title="Hauteur : écart total haut-bas visible, en % du prix"
        >
          ↕
          <input
            type="number"
            min="0.1"
            step="0.1"
            :value="fitHeight"
            @change="onFitHeightChange"
            @keydown.stop
          />
          %
        </label>
        <button
          v-if="fitLocked"
          type="button"
          class="chart-ext__btn -fit"
          title="Revenir à l’échelle de prix automatique"
          @click="releaseFit"
        >
          Libre
        </button>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

import Chart from './chart'
import { formatMarketPrice } from '@/services/productsService'
import { getDisplayedCandles } from './srchannels/chartCandles'

const SETTINGS_KEY = 'aggr-extremes'
const COLORS = { high: '#00e676', low: '#2979ff' }
/** length of the little line, in px */
const TICK_WIDTH = 22

interface Frame {
  left: number
  top: number
  width: number
  height: number
}

interface Mark {
  key: string
  x: number
  y: number
  color: string
  label: string
  below: boolean
  /** full width dotted level instead of a tiny tick */
  level?: boolean
}

@Component({
  name: 'ChartExtremes'
})
export default class ChartExtremes extends Vue {
  @Prop({ type: String, required: true }) paneId!: string
  /** function returning the chart controller (not reactive on purpose) */
  @Prop({ type: Function, required: true }) getChart!: () => Chart

  enabled = false
  /** optional dotted levels : high - pct % and low + pct % */
  showPct = false
  pct = 3
  /** « Ajuster » : visible width (duration or number of candles) and height (% of price) */
  fitValue = 2
  fitUnit: 'bars' | 'min' | 'h' | 'd' = 'h'
  fitHeight = 3
  /** the price scale follows fitHeight (until « Libre ») */
  fitLocked = false
  private fitApi: any = null
  marks: Mark[] = []
  root: Frame = { left: 0, top: 0, width: 0, height: 0 }
  plot: Frame = { left: 0, top: 0, width: 0, height: 0 }

  private raf = 0
  private signature = ''

  created() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY))

      this.enabled = !!saved && saved.enabled === true
      this.showPct = !!saved && saved.showPct === true
      this.pct = saved && +saved.pct > 0 ? +saved.pct : 3
      this.fitValue = saved && +saved.fitValue > 0 ? +saved.fitValue : 2
      this.fitUnit = saved && ['bars', 'min', 'h', 'd'].indexOf(saved.fitUnit) !== -1 ? saved.fitUnit : 'h'
      this.fitHeight = saved && +saved.fitHeight > 0 ? +saved.fitHeight : 3
    } catch (error) {
      // storage unavailable : default
    }
  }

  save() {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          enabled: this.enabled,
          showPct: this.showPct,
          pct: this.pct,
          fitValue: this.fitValue,
          fitUnit: this.fitUnit,
          fitHeight: this.fitHeight
        })
      )
    } catch (error) {
      // storage unavailable : not persisted
    }
  }

  onPctChange(event: Event) {
    const input = event.target as HTMLInputElement
    const value = +input.value

    this.pct = isFinite(value) && value > 0 ? value : this.pct
    input.value = String(this.pct)
    this.save()
  }

  mounted() {
    this.raf = requestAnimationFrame(this.tick)
  }

  beforeDestroy() {
    cancelAnimationFrame(this.raf)
    this.releaseFit()
  }

  onFitValueChange(event: Event) {
    const input = event.target as HTMLInputElement
    const value = +input.value

    this.fitValue = isFinite(value) && value > 0 ? value : this.fitValue
    input.value = String(this.fitValue)
    this.save()
  }

  onFitUnitChange(event: Event) {
    this.fitUnit = (event.target as HTMLSelectElement).value as any
    this.save()
  }

  onFitHeightChange(event: Event) {
    const input = event.target as HTMLInputElement
    const value = +input.value

    this.fitHeight = isFinite(value) && value > 0 ? value : this.fitHeight
    input.value = String(this.fitHeight)
    this.save()

    if (this.fitLocked) {
      this.applyFit()
    }
  }

  /** number of candles that must fit in the width */
  get fitBars(): number {
    const chart = this.getChart()
    const timeframe = chart && +chart.timeframe > 0 ? +chart.timeframe : 60
    const seconds =
      this.fitUnit === 'min'
        ? this.fitValue * 60
        : this.fitUnit === 'h'
        ? this.fitValue * 3600
        : this.fitUnit === 'd'
        ? this.fitValue * 86400
        : 0

    return this.fitUnit === 'bars' ? this.fitValue : seconds / timeframe
  }

  /**
   * Width : bar spacing so that the requested duration fills the plot.
   * Height : the main series gets a fixed price range around the last price
   * (fitHeight % of price in total), which the scale follows as the price moves.
   */
  applyFit() {
    const chart = this.getChart()
    const canvas = chart && chart.getChartCanvas()
    const api = chart && chart.getPriceApi()

    if (!chart || !chart.chartInstance || !canvas || !api) {
      return
    }

    const rightOffset = 5
    const width = canvas.getBoundingClientRect().width
    const spacing = Math.min(100, Math.max(0.2, width / (Math.max(1, this.fitBars) + rightOffset)))
    const timeScale = chart.chartInstance.timeScale()

    timeScale.applyOptions({ barSpacing: spacing, rightOffset })
    timeScale.scrollToPosition(rightOffset, false)

    this.fitLocked = true
    this.fitApi = null
    this.bindFit(api)
  }

  /** the provider is read by the price scale each time it computes its range */
  fitProvider = () => {
    const chart = this.getChart()
    const last = chart ? +chart.getPrice() || 0 : 0

    if (!this.fitLocked || !last || !(this.fitHeight > 0)) {
      return null
    }

    const half = (last * this.fitHeight) / 200

    return { priceRange: { minValue: last - half, maxValue: last + half } }
  }

  bindFit(api: any) {
    api.applyOptions({ autoscaleInfoProvider: this.fitProvider })
    this.fitApi = api

    if (api.priceScale) {
      api.priceScale().applyOptions({ autoScale: true })
    }
  }

  releaseFit() {
    const wasLocked = this.fitLocked

    this.fitLocked = false

    const chart = this.getChart()
    const api = this.fitApi || (chart && chart.getPriceApi())

    this.fitApi = null

    if (wasLocked && api) {
      try {
        api.applyOptions({ autoscaleInfoProvider: undefined })

        if (api.priceScale) {
          api.priceScale().applyOptions({ autoScale: true })
        }
      } catch (error) {
        // series already destroyed
      }
    }
  }

  toggle() {
    this.enabled = !this.enabled
    this.save()
  }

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

  tick() {
    this.raf = requestAnimationFrame(this.tick)
    this.refresh()
  }

  fmtPrice(price: number): string {
    const chart = this.getChart()
    const formatted = chart ? formatMarketPrice(price, chart.mainIndex) : price

    if (typeof formatted === 'string') {
      return formatted
    }

    return price >= 100 ? price.toFixed(2) : price >= 1 ? price.toFixed(4) : price.toFixed(6)
  }

  refresh() {
    const chart = this.getChart()

    if (!chart || !chart.chartInstance || !chart.chartElement) {
      return this.setFrame([], this.root, this.plot)
    }

    if (this.fitLocked) {
      const current = chart.getPriceApi()

      if (current && current !== this.fitApi) {
        this.bindFit(current)
      }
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

    if (!this.enabled) {
      return this.setFrame([], root, plot)
    }

    const timeScale = chart.chartInstance.timeScale()
    const range = timeScale.getVisibleRange() as { from: number; to: number }

    if (!range) {
      return this.setFrame([], root, plot)
    }

    const offset = chart.timezoneOffset || 0
    // visible range read from the PIXELS of the plot (follows zoom and scroll exactly) :
    // the time under the left edge / right edge, found by scanning for the 1st existing bar
    let left: number | null = null
    let right: number | null = null

    for (let x = 0; x <= plot.width && left === null; x += 6) {
      const time = timeScale.coordinateToTime(x as any)

      if (time !== null && typeof time !== 'undefined') {
        left = +(time as any)
      }
    }

    for (let x = plot.width; x >= 0 && right === null; x -= 6) {
      const time = timeScale.coordinateToTime(x as any)

      if (time !== null && typeof time !== 'undefined') {
        right = +(time as any)
      }
    }

    const from = (left !== null ? left : range.from) - offset
    const to = (right !== null ? right : range.to) - offset

    // highest high / lowest low of the candles that are VISIBLE (same candles as the chart)
    let highBar = null
    let lowBar = null

    const candles = getDisplayedCandles(chart, 400)
    // first candle >= from (candles are sorted by time)
    let lo = 0
    let hi = candles.length

    while (lo < hi) {
      const mid = (lo + hi) >> 1

      if (candles[mid].time < from) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }

    for (let i = lo; i < candles.length; i++) {
      const bar = candles[i]

      if (bar.time > to) {
        break
      }

      if (!highBar || bar.high > highBar.high) {
        highBar = bar
      }

      if (!lowBar || bar.low < lowBar.low) {
        lowBar = bar
      }
    }

    const marks: Mark[] = []
    const add = (key: string, time: number, price: number, color: string, below: boolean) => {
      const x = timeScale.timeToCoordinate((time + offset) as any) as number | null
      const y = api.priceToCoordinate(price) as number | null

      if (x === null || y === null || typeof x === 'undefined' || typeof y === 'undefined') {
        return
      }

      marks.push({
        key,
        x: Math.round(x - TICK_WIDTH / 2),
        y: Math.round(y),
        color,
        label: this.fmtPrice(price),
        below
      })
    }

    if (highBar) {
      add('high', highBar.time, highBar.high, COLORS.high, false)
    }

    if (lowBar) {
      add('low', lowBar.time, lowBar.low, COLORS.low, true)
    }

    if (this.showPct && highBar && lowBar) {
      const level = (key: string, price: number, color: string, text: string, below: boolean) => {
        const y = api.priceToCoordinate(price) as number | null

        if (y !== null && typeof y !== 'undefined') {
          marks.push({
            key,
            x: 0,
            y: Math.round(y),
            color,
            label: `${text} : ${this.fmtPrice(price)}`,
            below,
            level: true
          })
        }
      }

      level('high-pct', highBar.high * (1 - this.pct / 100), '#ff5252', `−${this.pct}%`, false)
      level('low-pct', lowBar.low * (1 + this.pct / 100), '#ff9100', `+${this.pct}%`, true)
    }

    this.setFrame(marks, root, plot)
  }

  setFrame(marks: Mark[], root: Frame, plot: Frame) {
    const signature =
      [root.left, root.top, root.width, root.height].join(',') +
      '|' +
      [plot.left, plot.top, plot.width, plot.height].join(',') +
      '|' +
      marks.map(m => `${m.key}:${m.x}:${m.y}:${m.label}`).join('#')

    if (signature === this.signature) {
      return
    }

    this.signature = signature
    this.marks = marks
    this.root = root
    this.plot = plot
  }
}
</script>

<style lang="scss" scoped>
.chart-ext {
  position: absolute;
  z-index: 2;
  overflow: hidden;
  pointer-events: none;
  font-size: 11px;

  &__plot {
    position: absolute;
    overflow: hidden;
    pointer-events: none;
  }

  &__mark {
    position: absolute;
    display: flex;
    align-items: center;
    height: 0;
    pointer-events: none;
  }

  &__tick {
    display: block;
    width: 22px;
    border-top: 2px solid currentColor;
  }

  &__level {
    position: absolute;
    left: 0;
    right: 0;
    height: 0;
    pointer-events: none;

    // only the line is faded (40%), not the text
    &::before {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      border-top: 1px dotted currentColor;
      opacity: 0.4;
    }
  }

  &__pct {
    display: flex;
    align-items: center;
    gap: 3px;
    padding: 1px 6px;
    margin-left: 4px;
    border-radius: 3px;
    background: rgba(17, 20, 30, 0.88);
    color: #d8dce6;

    select {
      height: 20px;
      padding: 0 2px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.06);
      color: inherit;
      font: inherit;
    }

    input[type='number'] {
      width: 44px;
      height: 20px;
      padding: 0 3px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.06);
      color: inherit;
      font: inherit;
    }
  }

  &__value {
    position: absolute;
    left: 26px;
    top: -16px;
    color: currentColor;
    font-weight: 600;
    white-space: nowrap;
    text-shadow: 0 0 3px #000, 0 0 3px #000;

    &.-below {
      top: 2px;
    }

    &.-level {
      left: 6px;
      top: -14px;
      font-weight: 400;

      &.-below {
        top: 2px;
      }
    }
  }

  &__controls {
    position: absolute;
    left: 78px;
    bottom: 6px;
    display: flex;
    flex-wrap: wrap;
    max-width: calc(100% - 90px);
    row-gap: 3px;
    align-items: center;
    pointer-events: auto;
  }

  &__btn {
    margin-left: 4px;
    padding: 2px 8px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 3px;
    background: rgba(17, 20, 30, 0.88);
    color: #d8dce6;
    font: inherit;
    cursor: pointer;

    &.-on {
      border-color: #4aa3ff;
    }
  }
}
</style>
