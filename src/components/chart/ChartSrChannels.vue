<template>
  <div class="chart-sr" :style="rootStyle">
    <div class="chart-sr__plot" :style="plotStyle">
      <template v-if="enabled">
        <div
          v-for="(band, index) in bands"
          :key="index"
          class="chart-sr__band"
          :style="{
            top: band.top + 'px',
            height: band.height + 'px',
            background: band.fill,
            borderColor: band.border
          }"
          :title="band.title"
        ></div>
      </template>

      <div class="chart-sr__controls" @mousedown.stop @dblclick.stop>
        <button
          type="button"
          class="chart-sr__btn"
          :class="enabled && '-on'"
          title="Canaux support / résistance (SR channels)"
          @click="toggle"
        >
          SR
        </button>
        <button
          v-if="enabled"
          type="button"
          class="chart-sr__btn"
          title="Réglages"
          @click="showSettings = !showSettings"
        >
          ⚙
        </button>

        <div v-if="enabled && showSettings" class="chart-sr__settings">
          <label>
            Pivot
            <input
              type="number"
              min="4"
              max="30"
              step="1"
              :value="settings.prd"
              @change="onNumber($event, 'prd', 4, 30)"
              @keydown.stop
            />
          </label>
          <label>
            Largeur max %
            <input
              type="number"
              min="1"
              max="8"
              step="1"
              :value="settings.channelWidth"
              @change="onNumber($event, 'channelWidth', 1, 8)"
              @keydown.stop
            />
          </label>
          <label>
            Force min
            <input
              type="number"
              min="1"
              step="1"
              :value="settings.minStrength"
              @change="onNumber($event, 'minStrength', 1, 100)"
              @keydown.stop
            />
          </label>
          <label>
            Nb max
            <input
              type="number"
              min="1"
              max="10"
              step="1"
              :value="settings.maxChannels"
              @change="onNumber($event, 'maxChannels', 1, 10)"
              @keydown.stop
            />
          </label>
          <label>
            Loopback
            <input
              type="number"
              min="100"
              max="400"
              step="10"
              :value="settings.loopback"
              @change="onNumber($event, 'loopback', 100, 400)"
              @keydown.stop
            />
          </label>
          <label title="Calcule les SR sur des bougies de cette durée (regroupées depuis le graphique)">
            Temps
            <select :value="settings.timeframe" @change="onTimeframe" @keydown.stop>
              <option v-for="tf in TIMEFRAMES" :key="tf.value" :value="tf.value">
                {{ tf.label }}
              </option>
            </select>
          </label>
          <div v-if="info" class="chart-sr__info">{{ info }}</div>
          <label>
            Source
            <select :value="settings.source" @change="onSource" @keydown.stop>
              <option value="High/Low">High/Low</option>
              <option value="Close/Open">Close/Open</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

import Chart from './chart'
import { getDisplayedCandles, groupCandles } from './srchannels/chartCandles'
import {
  DEFAULT_SR_SETTINGS,
  SrChannel,
  SrSettings,
  channelKind,
  computeSrChannels
} from './srchannels/srChannels'

const SETTINGS_KEY = 'aggr-sr-channels'

/** timeframes offered for the channels (0 = the chart's own timeframe) */
const TIMEFRAMES = [
  { value: 0, label: 'Graphique' },
  { value: 60, label: '1 min' },
  { value: 180, label: '3 min' },
  { value: 300, label: '5 min' },
  { value: 600, label: '10 min' },
  { value: 900, label: '15 min' },
  { value: 1800, label: '30 min' },
  { value: 3600, label: '1 h' },
  { value: 7200, label: '2 h' },
  { value: 14400, label: '4 h' },
  { value: 86400, label: '1 jour' }
]

/** channels are recomputed at most every N ms (or when a new bar appears) */
const RECOMPUTE_EVERY = 2000

const FILLS = {
  resistance: ['rgba(255, 82, 82, 0.25)', 'rgba(255, 82, 82, 0.6)'],
  support: ['rgba(0, 230, 118, 0.25)', 'rgba(0, 230, 118, 0.6)'],
  inside: ['rgba(120, 123, 134, 0.25)', 'rgba(120, 123, 134, 0.6)']
}

interface Frame {
  left: number
  top: number
  width: number
  height: number
}

interface Band {
  top: number
  height: number
  fill: string
  border: string
  title: string
}

@Component({
  name: 'ChartSrChannels'
})
export default class ChartSrChannels extends Vue {
  @Prop({ type: String, required: true }) paneId!: string
  /** function returning the chart controller (not reactive on purpose) */
  @Prop({ type: Function, required: true }) getChart!: () => Chart

  enabled = false
  showSettings = false
  settings: SrSettings & { timeframe: number } = {
    ...DEFAULT_SR_SETTINGS,
    timeframe: 0
  }
  TIMEFRAMES = TIMEFRAMES
  /** message under the settings (candle count, missing history ...) */
  info = ''

  bands: Band[] = []
  root: Frame = { left: 0, top: 0, width: 0, height: 0 }
  plot: Frame = { left: 0, top: 0, width: 0, height: 0 }

  private raf = 0
  private signature = ''
  private channels: SrChannel[] = []
  private computedAt = 0
  private computedKey = ''

  created() {
    this.load()
  }

  mounted() {
    this.raf = requestAnimationFrame(this.tick)
  }

  beforeDestroy() {
    cancelAnimationFrame(this.raf)
  }

  // ---------------------------------------------------------------------
  // settings
  // ---------------------------------------------------------------------

  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY))

      if (saved) {
        this.enabled = saved.enabled === true
        this.settings = {
          ...DEFAULT_SR_SETTINGS,
          timeframe: 0,
          ...saved.settings
        }
      }
    } catch (error) {
      // storage unavailable : defaults
    }
  }

  save() {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ enabled: this.enabled, settings: this.settings })
      )
    } catch (error) {
      // storage unavailable : not persisted
    }
  }

  toggle() {
    this.enabled = !this.enabled
    this.computedKey = ''
    this.save()
  }

  onNumber(event: Event, key: string, min: number, max: number) {
    const input = event.target as HTMLInputElement
    const value = Math.round(+input.value)
    const current = (this.settings as any)[key]

    this.settings = {
      ...this.settings,
      [key]: isFinite(value) ? Math.min(max, Math.max(min, value)) : current
    }
    input.value = String((this.settings as any)[key])
    this.computedKey = ''
    this.save()
  }

  onTimeframe(event: Event) {
    this.settings = {
      ...this.settings,
      timeframe: +(event.target as HTMLSelectElement).value || 0
    }
    this.computedKey = ''
    this.save()
  }

  onSource(event: Event) {
    this.settings = {
      ...this.settings,
      source:
        (event.target as HTMLSelectElement).value === 'Close/Open'
          ? 'Close/Open'
          : 'High/Low'
    }
    this.computedKey = ''
    this.save()
  }

  // ---------------------------------------------------------------------
  // styles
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

  // ---------------------------------------------------------------------
  // rendering loop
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

    // recompute the channels when something changed (or from time to time)
    const chunks = chart.chartCache.chunks
    const lastChunk = chunks[chunks.length - 1]
    const key = [
      chart.mainIndex,
      chunks.length,
      lastChunk ? lastChunk.to : 0,
      lastChunk ? lastChunk.bars.length : 0,
      JSON.stringify(this.settings),
      (chart as any).timeframe
    ].join('|')
    const now = Date.now()

    if (key !== this.computedKey || now - this.computedAt > RECOMPUTE_EVERY) {
      this.computedKey = key
      this.computedAt = now

      try {
        const chartTimeframe = +(chart as any).timeframe || 0
        const wanted = this.settings.timeframe

        if (wanted && chartTimeframe && wanted < chartTimeframe) {
          // can't build 1 min candles out of 5 min candles
          this.channels = []
          this.info = `Le graphique (${chartTimeframe}s) est plus grand que ${wanted}s : choisissez un temps ≥ au graphique`
        } else {
          const candles = groupCandles(getDisplayedCandles(chart, 1000), wanted)

          this.channels = computeSrChannels(candles, this.settings)
          this.info = candles.length
            ? `${candles.length} bougies` +
              (candles.length < this.settings.prd * 2 + 2 + 30
                ? ' (peu : reculez dans le temps pour charger plus d’historique)'
                : '')
            : ''
        }
      } catch (error) {
        console.error('[chart-sr] computation failed', error)
        this.channels = []
      }
    }

    const close = +chart.getPrice() || 0
    const bands: Band[] = []

    for (const channel of this.channels) {
      const yHigh = api.priceToCoordinate(channel.high) as number | null
      const yLow = api.priceToCoordinate(channel.low) as number | null

      if (
        yHigh === null ||
        yLow === null ||
        typeof yHigh === 'undefined' ||
        typeof yLow === 'undefined'
      ) {
        continue
      }

      const top = Math.min(yHigh, yLow)
      const colors = FILLS[channelKind(channel, close)]

      bands.push({
        top: Math.round(top * 2) / 2,
        height: Math.max(1, Math.round(Math.abs(yLow - yHigh) * 2) / 2),
        fill: colors[0],
        border: colors[1],
        title: `${channel.low} – ${channel.high} (force ${channel.strength})`
      })
    }

    this.setFrame(bands, root, plot)
  }

  setFrame(bands: Band[], root: Frame, plot: Frame) {
    const signature =
      [root.left, root.top, root.width, root.height].join(',') +
      '|' +
      [plot.left, plot.top, plot.width, plot.height].join(',') +
      '|' +
      bands.map(b => `${b.top}:${b.height}:${b.fill}`).join('#')

    if (signature === this.signature) {
      return
    }

    this.signature = signature
    this.bands = bands
    this.root = root
    this.plot = plot
  }
}
</script>

<style lang="scss" scoped>
.chart-sr {
  position: absolute;
  z-index: 2;
  overflow: hidden;
  pointer-events: none;
  font-size: 12px;

  &__plot {
    position: absolute;
    overflow: hidden;
    pointer-events: none;
  }

  &__band {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px solid;
    border-bottom: 1px solid;
    box-sizing: border-box;
    pointer-events: none;
  }

  &__controls {
    position: absolute;
    left: 6px;
    bottom: 6px;
    display: flex;
    align-items: flex-end;
    gap: 4px;
    pointer-events: auto;
  }

  &__btn {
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

  &__info {
    max-width: 170px;
    opacity: 0.7;
    font-size: 11px;
  }

  &__settings {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 6px 8px;
    border-radius: 4px;
    background: rgba(17, 20, 30, 0.95);
    color: #d8dce6;

    label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    input,
    select {
      width: 64px;
      height: 22px;
      padding: 0 4px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.06);
      color: inherit;
      font: inherit;
    }
  }
}
</style>
