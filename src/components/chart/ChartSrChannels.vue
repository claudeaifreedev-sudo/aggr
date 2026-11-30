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
            left: band.left + '%',
            width: band.width + '%',
            background: band.fill,
            borderColor: band.border
          }"
          :title="band.title"
        >
          <span v-if="band.label" class="chart-sr__tag">{{ band.label }}</span>
        </div>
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
          <div
            class="chart-sr__tfs"
            title="Temps des bougies utilisées pour calculer les SR (plusieurs possibles, affichés ensemble)"
          >
            <button
              v-for="tf in TIMEFRAMES"
              :key="tf.value"
              type="button"
              class="chart-sr__chip"
              :class="isTfOn(tf.value) && '-on'"
              @click="toggleTf(tf.value)"
            >
              {{ tf.short }}
            </button>
          </div>
          <label
            v-if="settings.timeframes.length > 1"
            title="Une colonne par temps, côte à côte, au lieu de tout superposer"
          >
            Côte à côte
            <input
              type="checkbox"
              :checked="settings.spread"
              @change="onSpread"
            />
          </label>
          <div v-for="(line, i) in infos" :key="i" class="chart-sr__info">{{ line }}</div>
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
  { value: 0, label: 'Graphique', short: 'Graph.' },
  { value: 60, label: '1 min', short: '1m' },
  { value: 120, label: '2 min', short: '2m' },
  { value: 180, label: '3 min', short: '3m' },
  { value: 300, label: '5 min', short: '5m' },
  { value: 600, label: '10 min', short: '10m' },
  { value: 900, label: '15 min', short: '15m' },
  { value: 1800, label: '30 min', short: '30m' },
  { value: 3600, label: '1 h', short: '1h' },
  { value: 7200, label: '2 h', short: '2h' },
  { value: 14400, label: '4 h', short: '4h' },
  { value: 21600, label: '6 h', short: '6h' },
  { value: 43200, label: '12 h', short: '12h' },
  { value: 86400, label: '1 jour', short: '1j' }
]

function tfLabel(value: number) {
  const tf = TIMEFRAMES.find(t => t.value === value)
  return tf ? tf.short : value + 's'
}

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
  left: number
  width: number
  label: string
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
  settings: SrSettings & { timeframes: number[]; spread: boolean } = {
    ...DEFAULT_SR_SETTINGS,
    timeframes: [0],
    spread: false
  }
  TIMEFRAMES = TIMEFRAMES
  /** messages under the settings (candle count, missing history ...) */
  infos: string[] = []

  bands: Band[] = []
  root: Frame = { left: 0, top: 0, width: 0, height: 0 }
  plot: Frame = { left: 0, top: 0, width: 0, height: 0 }

  private raf = 0
  private signature = ''
  private groups: { tf: number; channels: SrChannel[] }[] = []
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
        const timeframes =
          saved.settings && Array.isArray(saved.settings.timeframes)
            ? saved.settings.timeframes.filter((n: any) => +n >= 0).map(Number)
            : saved.settings && typeof saved.settings.timeframe === 'number'
            ? [saved.settings.timeframe]
            : [0]

        this.settings = {
          ...DEFAULT_SR_SETTINGS,
          spread: false,
          ...saved.settings,
          timeframes: timeframes.length ? timeframes : [0]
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

  isTfOn(value: number) {
    return this.settings.timeframes.indexOf(value) !== -1
  }

  toggleTf(value: number) {
    let list = this.settings.timeframes.slice()
    const index = list.indexOf(value)

    if (index === -1) {
      list.push(value)
    } else if (list.length > 1) {
      list.splice(index, 1)
    }

    // keep the order of the list above (small -> big)
    const order = TIMEFRAMES.map(t => t.value)
    list = list.sort((a, b) => order.indexOf(a) - order.indexOf(b))

    this.settings = { ...this.settings, timeframes: list }
    this.computedKey = ''
    this.save()
  }

  onSpread(event: Event) {
    this.settings = {
      ...this.settings,
      spread: (event.target as HTMLInputElement).checked
    }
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
        const base = getDisplayedCandles(chart, 1000)
        const groups: { tf: number; channels: SrChannel[] }[] = []
        const infos: string[] = []

        for (const wanted of this.settings.timeframes) {
          const name = tfLabel(wanted)

          if (wanted && chartTimeframe && wanted < chartTimeframe) {
            // can't build 1 min candles out of 5 min candles
            infos.push(`${name} : plus petit que le graphique (${chartTimeframe}s)`)
            continue
          }

          const candles = groupCandles(base, wanted)
          // not enough history for the pivot length : shrink it (min 3)
          const maxPrd = Math.floor((candles.length - 2) / 2)
          const prd = Math.max(3, Math.min(this.settings.prd, maxPrd))
          const channels = computeSrChannels(candles, { ...this.settings, prd })

          groups.push({ tf: wanted, channels })

          let line = `${name} : ${candles.length} bougies, ${channels.length} canal(aux)`

          if (prd < this.settings.prd) {
            line += ` — pivot réduit à ${prd} (historique chargé trop court)`
          }
          if (!channels.length) {
            line += candles.length < 10
              ? ' — trop peu de bougies : reculez dans le temps pour charger l’historique'
              : ' — aucun canal (essayez Force min ou Largeur max plus grands)'
          }
          infos.push(line)
        }

        this.groups = groups
        this.infos = infos
      } catch (error) {
        console.error('[chart-sr] computation failed', error)
        this.groups = []
      }
    }

    const close = +chart.getPrice() || 0
    const bands: Band[] = []

    const spread = this.settings.spread && this.groups.length > 1
    const columns = this.groups.length || 1

    this.groups.forEach((group, column) => {
      for (const channel of group.channels) {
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
        const label = tfLabel(group.tf)

        bands.push({
          left: spread ? (column * 100) / columns : 0,
          width: spread ? 100 / columns : 100,
          label: spread || this.groups.length > 1 ? label : '',
          top: Math.round(top * 2) / 2,
          height: Math.max(1, Math.round(Math.abs(yLow - yHigh) * 2) / 2),
          fill: colors[0],
          border: colors[1],
          title: `${label} · ${channel.low} – ${channel.high} (force ${channel.strength})`
        })
      }
    })

    this.setFrame(bands, root, plot)
  }

  setFrame(bands: Band[], root: Frame, plot: Frame) {
    const signature =
      [root.left, root.top, root.width, root.height].join(',') +
      '|' +
      [plot.left, plot.top, plot.width, plot.height].join(',') +
      '|' +
      bands.map(b => `${b.top}:${b.height}:${b.fill}:${b.left}:${b.width}:${b.label}`).join('#')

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

  &__tag {
    position: absolute;
    right: 2px;
    top: 0;
    font-size: 9px;
    line-height: 1;
    opacity: 0.8;
    color: #d8dce6;
  }

  &__tfs {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    max-width: 190px;
  }

  &__chip {
    padding: 1px 5px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 3px;
    background: transparent;
    color: #d8dce6;
    font: inherit;
    font-size: 11px;
    cursor: pointer;

    &.-on {
      border-color: #4aa3ff;
      background: rgba(74, 163, 255, 0.25);
    }
  }

  &__info {
    max-width: 190px;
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

    input[type='checkbox'] {
      width: auto;
      height: auto;
    }

    input:not([type='checkbox']),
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
