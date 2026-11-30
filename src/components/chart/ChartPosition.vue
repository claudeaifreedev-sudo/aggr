<template>
  <div class="chart-position" :style="rootStyle">
    <!-- fixed bar : side / leverage / margin / TP / SL -->
    <div class="chart-position__bar" @mousedown.stop @dblclick.stop>
      <div class="chart-position__barrow">
      <button
        type="button"
        class="chart-position__btn"
        :class="enabled && '-on'"
        title="Activer / désactiver le simulateur de position"
        @click="toggleEnabled"
      >
        Sim
      </button>

      <label
        v-if="enabled"
        class="chart-position__field"
        title="Masquer tout le simulateur (bandeau, lignes, étiquettes, menu). Il continue de tourner : décochez pour tout réafficher"
      >
        <input type="checkbox" :checked="hideAll" @change="onHideAllChange" />
        Masquer
      </label>

      <template v-if="enabled && !hideAll">
        <label
          class="chart-position__field"
          title="Tout à la souris : double-clic = menu Achat / Vente / TP / SL près du curseur"
        >
          <input type="checkbox" :checked="mouseMode" @change="onMouseModeChange" />
          Souris
        </label>

        <label
          class="chart-position__field"
          title="Coché : un nouvel ordre s’AJOUTE aux positions existantes au lieu de remplacer la position active"
        >
          <input type="checkbox" v-model="addNew" />
          Nouveau
        </label>

        <button
          v-if="!mouseMode"
          type="button"
          class="chart-position__btn -buy"
          :class="side === 'buy' && '-active'"
          @click="setSide('buy')"
        >
          Achat
        </button>
        <button
          v-if="!mouseMode"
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

        <label
          class="chart-position__field"
          title="Comme sur OKX : marge = argent engagé, taille = marge × levier"
        >
          <select :value="amountMode" @change="onAmountModeChange" @keydown.stop>
            <option value="margin">Marge</option>
            <option value="size">Taille</option>
          </select>
          <input
            type="number"
            min="0"
            step="any"
            class="-wide"
            :value="amountValue"
            @change="onMarginChange"
            @keydown.stop
          />
          <select :value="currency" @change="onCurrencyChange" @keydown.stop>
            <option value="USDT">USDT</option>
            <option value="USDC">USDC</option>
          </select>
        </label>

        <span class="chart-position__tag">Isolée</span>

        <label
          class="chart-position__field"
          title="Distance du TP à l'entrée, en % de prix (ex. 2). Appliquée tout de suite à la position active et aux prochains placements"
        >
          TP
          <input
            type="number"
            min="0.01"
            step="0.1"
            :value="tpPct"
            @change="onTargetPctChange('tp', $event)"
            @keydown.stop
          />
          %
        </label>
        <label
          class="chart-position__field"
          title="Distance du SL à l'entrée, en % de prix (ex. 1). Appliquée tout de suite à la position active et aux prochains placements"
        >
          SL
          <input
            type="number"
            min="0.01"
            step="0.1"
            :value="slPct"
            @change="onTargetPctChange('sl', $event)"
            @keydown.stop
          />
          %
        </label>

        <button
          v-if="!mouseMode"
          type="button"
          class="chart-position__btn -tp"
          :class="armed === 'tp' && '-active'"
          title="Armer un TP, puis double-clic sur le graphique (touche T)"
          @click="arm('tp')"
        >
          TP
        </button>
        <button
          v-if="!mouseMode"
          type="button"
          class="chart-position__btn -sl"
          :class="armed === 'sl' && '-active'"
          title="Armer un SL, puis double-clic sur le graphique (touche S)"
          @click="arm('sl')"
        >
          SL
        </button>
        <select
          v-if="positions.length > 1"
          :value="activeId"
          title="Position active (reçoit TP / SL, remplacée par un nouvel ordre)"
          @change="onActiveChange"
          @keydown.stop
        >
          <option v-for="(item, i) in positions" :key="item.id" :value="item.id">
            #{{ i + 1 }} {{ item.side === 'buy' ? 'Achat' : 'Vente' }}
          </option>
        </select>
        <button
          v-if="position"
          type="button"
          class="chart-position__btn"
          title="Supprimer la position active (Échap)"
          @click="clearPosition"
        >
          ✕
        </button>
        <button
          v-if="position"
          type="button"
          class="chart-position__btn"
          title="Clôturer au marché la position active : le gain ou la perte est ajouté tout de suite au Dispo (une position pas encore prise est simplement annulée)"
          @click="closeAtMarket()"
        >
          Marché
        </button>
        <button
          v-if="positions.length > 1"
          type="button"
          class="chart-position__btn"
          title="Supprimer toutes les positions"
          @click="clearAll"
        >
          Tout
        </button>
        <button
          type="button"
          class="chart-position__btn"
          title="Envoyer les positions #1…#n (avec TP / SL) au connecteur local aggr-bridge, puis relire ce qu'il contient (ordres préparés dans son onglet Trader)"
          @click="sendToBridge()"
        >
          Bridge
        </button>
        <label
          class="chart-position__field"
          title="Synchronisation automatique avec le compte (via le connecteur), sans confirmation : chaque changement ici part en ordre, chaque changement du compte revient ici"
        >
          <input type="checkbox" :checked="autoSync" @change="toggleAutoSync($event)" />
          Auto
        </label>
        <span
          class="chart-position__link"
          :class="linked && '-on'"
          :title="linked ? 'Connecté au connecteur : les ordres préparés dans le bridge arrivent ici instantanément' : 'Non connecté au connecteur (cliquez sur Bridge pour saisir le jeton)'"
          >●</span
        >
        <span v-if="notice" class="chart-position__notice">{{ notice }}</span>
      </template>
      </div>

      <div v-if="enabled && !hideAll" class="chart-position__barrow">
        <label class="chart-position__field" title="Solde simulé disponible">
          Dispo
          <input
            type="number"
            min="0"
            step="any"
            class="-wide"
            :value="balance"
            @change="onBalanceChange"
            @keydown.stop
          />
          {{ currency }}
        </label>
        <button
          v-for="pct in [20, 40, 60, 80, 100]"
          :key="pct"
          type="button"
          class="chart-position__btn"
          :class="Math.round(pctUsed) === pct && '-on'"
          :title="pct + '% du disponible engagé en marge'"
          @click="setPercent(pct)"
        >
          {{ pct }}%
        </button>
        <input
          type="range"
          class="chart-position__slider"
          min="0"
          max="100"
          step="1"
          :value="Math.min(100, Math.round(pctUsed))"
          title="Part du disponible engagée en marge"
          @input="onSliderInput"
        />
        <span class="chart-position__summary" :class="pctUsed > 100 && '-warn'">
          {{ summary }}
        </span>
      </div>
    </div>

    <!-- plot area : lines + tooltip -->
    <div class="chart-position__plot" :style="plotStyle">
      <template v-if="enabled && !disabled && !hideAll">
        <div
          v-for="line in lines"
          :key="line.key"
          class="chart-position__line"
          :class="[line.dashed && '-dashed', line.dotted && '-dotted', line.bare && '-bare']"
          :style="{ top: line.y + 'px', color: line.color, opacity: line.opacity }"
        >
          <span
            class="chart-position__label"
            :style="{
              color: line.labelColor || line.color,
              left: line.labelLeft === null ? null : line.labelLeft + 'px',
              right: line.labelLeft === null ? null : 'auto'
            }"
            >{{ line.label }}</span
          >
        </div>
      </template>

      <div
        v-if="draft && enabled && !disabled && !hideAll"
        class="chart-position__panel"
        :style="panelStyle"
        @mousedown.stop
        @dblclick.stop
        @mouseleave="draft.hover = null"
      >
        <div class="chart-position__row -title">
          {{ fmtPrice(draft.price) }} {{ fmtPct(pctVsLast(draft.price, draft.last)) }}
          vs prix actuel
          <button
            type="button"
            class="chart-position__close"
            title="Fermer (Échap)"
            @click="closeDraft"
          >
            ✕
          </button>
        </div>
        <div class="chart-position__choices">
          <button
            v-for="choice in choices"
            :key="choice.id"
            type="button"
            class="chart-position__btn"
            :class="[choice.cls, panelView === choice.id && '-active']"
            :disabled="choice.disabled"
            @mouseenter="draft.hover = choice.id"
            @click="applyChoice(choice.id)"
          >
            {{ choice.label }}
          </button>
        </div>
        <div v-if="positions.length > 1" class="chart-position__choices">
          <button
            v-for="(item, i) in positions"
            :key="item.id"
            type="button"
            class="chart-position__btn"
            :class="isTargeted(item) && '-on'"
            :style="{
              borderColor: entryColorOf(i),
              color: entryColorOf(i),
              backgroundColor: isTargeted(item) ? entryColorOf(i) + '40' : null
            }"
            :title="'Agir sur la position #' + (i + 1)"
            @click="draft.targetId = item.id"
          >
            #{{ i + 1 }}
          </button>
        </div>
        <div
          v-for="(row, index) in panelRows"
          :key="index"
          class="chart-position__row"
          :class="row.cls"
        >
          {{ row.text }}
        </div>
      </div>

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
  DANGER_RATIO,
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
 * - double click (left)  : place / move the entry (or the armed TP / SL). A position already TAKEN is never
 *                          replaced : the double click creates a new # instead
 * - triple click (left)  : close the active position at market (gain / loss goes to the available balance)
 * - wheel click (middle) : take a position at market, right now
 * - side buttons 3 / 4   : move the TP or SL nearest to the mouse to the mouse price
 * - T / S keys           : arm a take profit / a stop loss
 * - Escape               : disarm, then cancel the position
 * - right click is NOT used : aggr already uses it for price alerts
 */
const GESTURES = {
  armTakeProfitKey: 't',
  armStopLossKey: 's',
  cancelKey: 'escape'
}

const SETTINGS_KEY = 'aggr-position-simulator'

/** entry color of the 1st, 2nd, 3rd ... position (then it loops) */
const ENTRY_PALETTE = [
  '#4aa3ff',
  '#b388ff',
  '#ff80ab',
  '#ffd740',
  '#69f0ae',
  '#40c4ff',
  '#ff9e80'
]
/** each next position is this much more transparent (10%) */
const OPACITY_STEP = 0.1
const MIN_OPACITY = 0.4
/** each next position's labels are shifted by this many px to the right */
const LABEL_STEP = 100

const COLORS = {
  entry: '#4aa3ff',
  liquidation: '#ff9800',
  takeProfit: '#00c853',
  stopLoss: '#ff1744',
  draft: '#9e9e9e',
  danger: '#ffcc80'
}

interface Frame {
  left: number
  top: number
  width: number
  height: number
}

const BRIDGE_URL = 'http://127.0.0.1:8787'
const BRIDGE_TOKEN_KEY = 'aggr-bridge-token'

/** stable quotes that aggr turns into « USD » (BTW-USDT-SWAP -> BTWUSD) */
const BRIDGE_STABLES = ['FDUSD', 'USDT', 'USDC', 'BUSD', 'TUSD', 'USDD', 'USDE', 'UST', 'DAI', 'USD']

/**
 * pair as aggr names it on a chart (HYPEUSD, BTWUSD ...) : no exchange, no suffix.
 * chart.mainIndex has this form, never « OKEX:BTW-USDT-SWAP », so two markets are compared with it.
 */
function bridgePairKey(market: string): string {
  let text = String(market || '')
    .replace(/^[^:]*:/, '')
    .toUpperCase()
    .trim()
  const parts = text.split('-')

  if (parts.length >= 2) {
    let quote = parts[1].split('_')[0]
    if (BRIDGE_STABLES.indexOf(quote) !== -1) {
      quote = 'USD'
    }
    return parts[0] + quote
  }

  text = text.replace(/[^A-Z0-9]/g, '')
  for (const quote of BRIDGE_STABLES) {
    if (text.length > quote.length && text.endsWith(quote)) {
      return text.slice(0, -quote.length) + 'USD'
    }
  }

  return text
}

interface Position {
  id: number
  /** targets placed automatically follow the entry, targets placed by hand never move */
  tpAuto: boolean
  slAuto: boolean
  market: string
  side: PositionSide
  leverage: number
  margin: number
  currency: string
  entry: number
  tp: number | null
  sl: number | null
  /** connector reference : a-… order sent from here, p:… position of the exchange, b-… order prepared in the bridge */
  ref?: string
  /** pending (order waiting) | open (position) | sim */
  status?: string
  /** simulation only : the price reached the entry (nothing was sent to the exchange) */
  simTaken?: boolean
}

interface Cursor {
  inside: boolean
  x: number
  y: number
  price: number
  last: number
}

type Choice = PositionSide | 'tp' | 'sl'

interface Draft {
  price: number
  last: number
  x: number
  y: number
  suggested: Choice
  /** position the menu acts on (null = automatic : 1st one without this TP / SL, else the active one) */
  targetId: number | null
  hover: Choice | null
}

interface RenderedLine {
  key: string
  y: number
  color: string
  dashed: boolean
  label: string
  /** text color when it differs from the line color (TP green, SL red) */
  labelColor?: string
  dotted?: boolean
  /** no line, label only */
  bare?: boolean
  /** 1 = full, lower for the next positions */
  opacity: number
  /** x of the label (px, null = right aligned) : staggered when there are several positions */
  labelLeft: number | null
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
  /** everything hidden (bar, lines, labels, menu) : the simulation keeps running */
  hideAll = false
  side: PositionSide = 'buy'
  leverage = 10
  margin = 100
  currency = 'USDT'
  /** simulated available balance (in the margin currency) */
  balance = 1000
  /** "everything with the mouse" mode : double click opens a menu next to the cursor */
  mouseMode = false
  /** the amount input is the margin or the size (margin x leverage), like on OKX */
  amountMode: 'margin' | 'size' = 'margin'
  /** default TP / SL distance (% of price) in mouse mode */
  /** TP / SL distance from the entry, in % of price */
  tpPct = 2
  slPct = 1

  draft: Draft | null = null
  positions: Position[] = []
  /** position that receives TP / SL and is replaced by a new entry */
  activeId = 0
  /** checked : a new entry ADDS a position instead of replacing the active one */
  addNew = false
  private seq = 0
  armed: 'tp' | 'sl' | null = null
  notice = ''
  /** every change of the positions is pushed to aggr-bridge with no confirmation */
  autoSync = false
  /** true once the exchange state was read after enabling Auto : only then local changes may be pushed */
  pulled = false
  private syncTimeout: number
  private pollTimer: number
  private lastSig = ''
  private lastChange = 0
  private pushing = false
  private pulling = false
  /** live connection (server-sent events) with the connector */
  linked = false
  private stream: EventSource | null = null
  private streamMarket = ''
  private streamRetry = 0
  private streamTimer = 0
  private pullTimer = 0
  private pullAgain = false
  private lastWarn = 0
  private placeTimer = 0
  private simTimer: number
  private simBarTime: any = null
  private simBarHigh = 0
  private simBarLow = 0
  private liveSentAt = 0
  private liveSentPrice = 0
  /** simulated positions closed here (TP / SL / liquidation) : never added again if the bridge still lists them */
  private replacedRefs = new Set<string>()
  private readonly tag = Math.random().toString(36).slice(2, 8)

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

    // the simulation must keep running when this tab is hidden (requestAnimationFrame stops, timers do not)
    this.simTimer = window.setInterval(() => {
      this.simCheck()
      this.pushLive()
    }, 1000)

    // the connector tells us when something happens : no polling
    if (this.readToken()) {
      this.openStream()
    }

    if (this.autoSync) {
      this.startPolling()
    }
  }

  beforeDestroy() {
    cancelAnimationFrame(this.raf)
    window.clearInterval(this.simTimer)
    window.clearTimeout(this.placeTimer)
    window.removeEventListener('keydown', this.onKeyDown)
    window.clearTimeout(this.noticeTimeout)
    window.clearTimeout(this.syncTimeout)
    window.clearInterval(this.pollTimer)
    window.clearTimeout(this.pullTimer)
    this.closeStream()
    this.unbind()
  }

  @Watch('balance')
  onBalanceChanged() {
    this.onPositionsChanged()
  }

  @Watch('positions', { deep: true })
  onPositionsChanged() {
    // the bridge always mirrors the positions (no click needed) ; « Auto » only lets it trade them
    if (!this.autoSync && !this.linked) {
      return
    }

    // changes that come from the exchange (applyRemote) are never sent back
    const sig = this.payloadSignature()
    if (sig === this.lastSig) {
      return
    }
    this.lastSig = sig
    this.lastChange = Date.now()

    if (!this.pulled) {
      return
    }

    this.pushSoon()
  }

  /** debounced : dragging a TP / SL line sends only the final value */
  pushSoon() {
    window.clearTimeout(this.syncTimeout)
    this.syncTimeout = window.setTimeout(() => {
      this.syncTimeout = 0
      this.sendToBridge(false, true)
    }, 200)
  }

  /** stable identifier of a position for the connector (the #n number changes when one is deleted) */
  keyOf(item: Position): string {
    return this.tag + '-' + item.id
  }

  payloadPositions() {
    return this.positions.map((item, index) => ({
      id: index + 1,
      key: this.keyOf(item),
      ref: item.ref || undefined,
      // what the bridge shows in its tabs : real order (pending / open) or simulation (waiting / taken)
      state:
        item.status === 'pending' || item.status === 'open'
          ? item.status
          : item.simTaken
          ? 'sim-taken'
          : 'sim-waiting',
      market: item.market,
      side: item.side,
      leverage: item.leverage,
      margin: item.margin,
      currency: item.currency,
      entry: item.entry,
      tp: item.tp || 0,
      sl: item.sl || 0
    }))
  }

  payloadSignature(): string {
    return JSON.stringify([
      this.payloadPositions().map(item => ({ ...item, id: 0 })),
      this.balance
    ])
  }

  toggleAutoSync(event?: Event) {
    if (this.autoSync) {
      this.stopAuto()
      return
    }

    const unsynced = this.positions.filter(item => !item.ref).length
    if (
      unsynced &&
      !window.confirm(
        `Auto : ${unsynced} position(s) locale(s) vont être envoyées au connecteur et, si celui-ci est en synchronisation automatique, passées en ordres sur le compte choisi, sans autre confirmation. Continuer ?`
      )
    ) {
      if (event && event.target) {
        ;(event.target as HTMLInputElement).checked = false
      }
      return
    }

    this.autoSync = true
    this.saveSettings()
    this.startPolling()
  }

  stopAuto() {
    this.autoSync = false
    this.pulled = false
    window.clearTimeout(this.syncTimeout)
    this.syncTimeout = 0
    window.clearInterval(this.pollTimer)
    this.saveSettings()
  }

  startPolling() {
    window.clearInterval(this.pollTimer)
    this.pulled = false
    this.lastSig = ''
    this.pullFromBridge()
    this.openStream()
    // safety net only : the live stream does the real work (a lost signal is caught within 30 s)
    this.pollTimer = window.setInterval(() => {
      if (!document.hidden) {
        this.pullFromBridge()
      }
    }, 30000)
  }

  /**
   * Live connection with the connector (Server-Sent Events) : it sends a signal
   * the moment an order is prepared in the bridge or the account changes, and
   * we read /api/aggr/sync right then. The market is sent along so the bridge
   * knows which chart shows what.
   */
  openStream() {
    const token = this.readToken()
    const chart = this.getChart()
    const market = chart ? String(chart.mainIndex || '') : ''

    if (!token || typeof EventSource === 'undefined') {
      return
    }

    if (this.stream && this.streamMarket === market) {
      return
    }

    this.closeStream()
    this.streamMarket = market

    const url =
      BRIDGE_URL +
      '/api/aggr/events?token=' +
      encodeURIComponent(token) +
      '&market=' +
      encodeURIComponent(market)
    const stream = new EventSource(url)

    this.stream = stream

    stream.addEventListener('ready', () => {
      this.streamRetry = 0
      this.linked = true
      this.pullFromBridge()
    })
    stream.addEventListener('sync', () => this.pullFromBridge())
    stream.addEventListener('locked', () => {
      this.linked = false
    })
    stream.onerror = () => {
      this.linked = false

      // an HTTP error (locked connector, bad token) is final for the browser : retry ourselves
      if (stream.readyState === EventSource.CLOSED && this.stream === stream) {
        this.stream = null
        this.streamMarket = ''
        this.streamRetry = Math.min(this.streamRetry + 1, 6)
        window.clearTimeout(this.streamTimer)
        this.streamTimer = window.setTimeout(
          () => this.openStream(),
          this.streamRetry * 5000
        )
      }
    }
  }

  closeStream() {
    window.clearTimeout(this.streamTimer)

    if (this.stream) {
      const stream = this.stream

      this.stream = null
      this.streamMarket = ''
      stream.close()
    }

    this.linked = false
  }

  @Watch('disabled')
  onDisabledChanged() {
    this.armed = null
    this.draft = null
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
      this.hideAll = saved.hideAll === true
      this.side = saved.side === 'sell' ? 'sell' : 'buy'
      this.leverage = sanitizeLeverage(saved.leverage, 10)
      this.margin = sanitizeMargin(saved.margin, 100)
      this.currency = saved.currency === 'USDC' ? 'USDC' : 'USDT'
      this.balance = sanitizeMargin(saved.balance, 1000)
      this.mouseMode = saved.mouseMode === true
      this.amountMode = saved.amountMode === 'size' ? 'size' : 'margin'
      // older versions stored one distance for both
      this.tpPct = sanitizeMargin(saved.tpPct !== undefined ? saved.tpPct : saved.defaultPct, 2)
      this.slPct = sanitizeMargin(saved.slPct !== undefined ? saved.slPct : saved.defaultPct, 1)
      this.autoSync = saved.autoSync === true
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
          hideAll: this.hideAll,
          side: this.side,
          leverage: this.leverage,
          margin: this.margin,
          currency: this.currency,
          balance: this.balance,
          mouseMode: this.mouseMode,
          amountMode: this.amountMode,
          tpPct: this.tpPct,
          slPct: this.slPct,
          autoSync: this.autoSync
        })
      )
    } catch (error) {
      // storage unavailable : not persisted
    }
  }

  onHideAllChange(event: Event) {
    this.hideAll = (event.target as HTMLInputElement).checked
    this.armed = null
    this.draft = null
    this.saveSettings()
  }

  toggleEnabled() {
    this.enabled = !this.enabled
    this.armed = null
    this.draft = null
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

  get amountValue(): number {
    const value = this.amountMode === 'size' ? this.margin * this.leverage : this.margin

    return Math.round(value * 1e6) / 1e6
  }

  onMarginChange(event: Event) {
    const input = event.target as HTMLInputElement
    const value = sanitizeMargin(input.value, this.amountValue)

    this.margin = this.amountMode === 'size' ? value / sanitizeLeverage(this.leverage, 10) : value
    input.value = String(this.amountValue)
    this.saveSettings()
  }

  onBalanceChange(event: Event) {
    const input = event.target as HTMLInputElement

    this.balance = sanitizeMargin(input.value, this.balance)
    input.value = String(this.balance)
    this.saveSettings()
  }

  /** margin = pct % of the available balance (size = margin x leverage) */
  setPercent(pct: number) {
    this.margin = Math.max(1e-8, (this.balance * pct) / 100)
    this.saveSettings()
  }

  onSliderInput(event: Event) {
    this.setPercent(+(event.target as HTMLInputElement).value)
  }

  get pctUsed(): number {
    return this.balance > 0 ? (this.margin / this.balance) * 100 : 0
  }

  /** base asset of the chart's market (BTC, HYPE, BTW ...) */
  get baseSymbol(): string {
    const chart = this.getChart()
    const pair = String((chart && chart.mainIndex) || '').replace(/^[^:]*:/, '')
    const parts = pair.split(/[-_/]/)

    if (parts.length > 1 && parts[0]) {
      return parts[0].toUpperCase()
    }

    return pair.replace(/(USDT|USDC|BUSD|USD|PERP|EUR)+$/i, '').toUpperCase()
  }

  get summary(): string {
    const lev = sanitizeLeverage(this.leverage, 10)
    const size = this.margin * lev
    const last = this.cursor.last
    let text = `Marge ${this.fmtNumber(this.margin)} · Taille ${this.fmtNumber(size)} ${
      this.currency
    }`

    if (last > 0) {
      text += ` ≈ ${this.fmtQty(size / last)} ${this.baseSymbol}`
    }

    if (this.pctUsed > 100.0001) {
      text += ' · > dispo'
    }

    return text
  }

  fmtQty(value: number): string {
    return value.toLocaleString('fr-FR', { maximumSignificantDigits: 4 })
  }

  onAmountModeChange(event: Event) {
    this.amountMode = (event.target as HTMLSelectElement).value === 'size' ? 'size' : 'margin'
    this.saveSettings()
  }

  onMouseModeChange(event: Event) {
    this.mouseMode = (event.target as HTMLInputElement).checked
    this.armed = null
    this.draft = null
    this.saveSettings()
  }

  onTargetPctChange(kind: 'tp' | 'sl', event: Event) {
    const input = event.target as HTMLInputElement
    const value = sanitizeMargin(input.value, kind === 'tp' ? this.tpPct : this.slPct)

    if (kind === 'tp') {
      this.tpPct = value
    } else {
      this.slPct = value
    }

    input.value = String(value)
    this.saveSettings()
    this.applyTargetPct(kind)
  }

  /** puts the active position's TP (or SL) at tpPct % (slPct %) from its entry */
  applyTargetPct(kind: 'tp' | 'sl') {
    const position = this.position

    if (!position) {
      return
    }

    const dir = position.side === 'buy' ? 1 : -1
    const price =
      kind === 'tp'
        ? position.entry * (1 + (dir * this.tpPct) / 100)
        : Math.max(position.entry * (1 - (dir * this.slPct) / 100), position.entry * 1e-9)

    this.positions = this.positions.map(item => {
      if (item.id !== position.id) {
        return item
      }

      return kind === 'tp'
        ? { ...item, tp: this.roundPrice(price), tpAuto: true }
        : { ...item, sl: this.roundPrice(price), slAuto: true }
    })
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

  get position(): Position | null {
    return this.positions.find(item => item.id === this.activeId) || null
  }

  get panelStyle() {
    const draft = this.draft
    const flipX = draft.x > this.plot.width - 300
    const flipY = draft.y > this.plot.height - 240

    return {
      left: (flipX ? draft.x - 284 : draft.x + 14) + 'px',
      top: (flipY ? draft.y - 214 : draft.y + 14) + 'px'
    }
  }

  get choices() {
    const hasPosition = !!this.position

    return [
      { id: 'buy', label: 'Achat', cls: '-buy', disabled: false },
      { id: 'sell', label: 'Vente', cls: '-sell', disabled: false },
      { id: 'tp', label: 'TP', cls: '-tp', disabled: !hasPosition },
      { id: 'sl', label: 'SL', cls: '-sl', disabled: !hasPosition }
    ]
  }

  /** choice whose details are shown : hovered one, else the suggested one */
  get panelView(): Choice {
    return this.draft
      ? this.draft.hover || this.suggestedFor(this.draft)
      : 'buy'
  }

  /** suggestion recomputed for the position currently targeted by the menu */
  suggestedFor(draft: Draft): Choice {
    const id = draft.targetId !== null ? draft.targetId : this.activeId
    const position = this.positions.find(item => item.id === id)

    if (!position) {
      return draft.suggested
    }

    const dir = position.side === 'buy' ? 1 : -1

    return (draft.price - position.entry) * dir > 0 ? 'tp' : 'sl'
  }

  /** first position without this target, else the active one */
  resolveTarget(kind: 'tp' | 'sl'): number {
    const free = this.positions.find(item => !item[kind])

    return free ? free.id : this.activeId
  }

  /** position the menu currently acts on */
  get panelPosition(): Position | null {
    const draft = this.draft

    if (!draft) {
      return null
    }

    const view = this.panelView
    let id = draft.targetId

    if (id === null) {
      id = view === 'tp' || view === 'sl' ? this.resolveTarget(view) : this.activeId
    }

    return this.positions.find(item => item.id === id) || null
  }

  isTargeted(item: Position): boolean {
    const target = this.panelPosition

    return !!target && target.id === item.id
  }

  entryColorOf(index: number): string {
    return ENTRY_PALETTE[index % ENTRY_PALETTE.length]
  }

  get panelRows(): TooltipRow[] {
    const draft = this.draft

    if (!draft) {
      return []
    }

    const view = this.panelView
    const rows: TooltipRow[] = []

    if (view === 'tp' || view === 'sl') {
      const position = this.panelPosition

      if (!position) {
        return rows
      }

      const result = evaluate(this.setupOf(position), draft.price)

      rows.push({
        text: `${view.toUpperCase()} ici : ${this.fmtMoney(result.pnl)} ${
          position.currency
        } (${this.fmtPct(result.roe)} de la marge)`,
        cls: result.pnl >= 0 ? '-up' : '-down'
      })
      rows.push({ text: 'Clic : placer ici', cls: '-hint' })

      return rows
    }

    const setup: PositionSetup = {
      side: view,
      leverage: sanitizeLeverage(this.leverage, 10),
      margin: sanitizeMargin(this.margin, 100),
      entry: draft.price
    }
    const { tp, sl } = this.defaultTargets(setup)
    const tpResult = evaluate(setup, tp)
    const slResult = evaluate(setup, sl)

    rows.push({
      text: `${this.sideLabel(view)} ×${setup.leverage} · marge ${this.fmtNumber(
        setup.margin
      )} · taille ${this.fmtNumber(setup.margin * setup.leverage)} ${
        this.currency
      } ≈ ${this.fmtQty((setup.margin * setup.leverage) / setup.entry)} ${this.baseSymbol}`
    })
    rows.push({
      text: `TP ${this.fmtPrice(tp)} : ${this.fmtMoney(tpResult.pnl)} ${
        this.currency
      } (${this.fmtPct(tpResult.roe)})`,
      cls: '-up'
    })
    rows.push({
      text: `SL ${this.fmtPrice(sl)} : ${this.fmtMoney(slResult.pnl)} ${
        this.currency
      } (${this.fmtPct(slResult.roe)})`,
      cls: '-down'
    })
    rows.push({
      text: `Liquidation ${this.fmtPrice(liquidationPrice(setup))} (${this.fmtPct(
        liquidationPct(setup)
      )})`,
      cls: '-warn'
    })
    rows.push({
      text: this.position
        ? 'Clic : remplace la position actuelle'
        : 'Clic : valider cet ordre',
      cls: '-hint'
    })

    return rows
  }

  /**
   * Lines of text shown next to the mouse
   */
  get tooltip(): TooltipRow[] | null {
    const cursor = this.cursor

    if (
      !this.enabled ||
      this.hideAll ||
      this.disabled ||
      this.draft ||
      !cursor.inside ||
      !cursor.price
    ) {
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
        text: `Taille ${this.fmtNumber(setup.margin * setup.leverage)} ${
          this.currency
        } ≈ ${this.fmtQty((setup.margin * setup.leverage) / price)} ${this.baseSymbol}`
      })
      rows.push({
        text: `Liquidation si entrée ici : ${this.fmtPrice(
          liquidationPrice(setup)
        )} (${this.fmtPct(liquidationPct(setup))})`,
        cls: '-warn'
      })
      rows.push({
        text: this.mouseMode
          ? 'Double-clic : ouvrir le menu ici'
          : 'Double-clic : placer l’ordre ici · 3 clics : clôturer · molette : au marché',
        cls: '-hint'
      })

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

    if (result.danger && !result.liquidated) {
      rows.push({
        text: `⚠ DANGER de liquidation : ${Math.round(
          result.dangerRatio * 100
        )}% du chemin parcouru`,
        cls: '-down'
      })
    }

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

    rows.push({
      text: this.mouseMode
        ? 'Double-clic : menu (TP / SL / nouvel ordre)'
        : this.position && this.position.simTaken
        ? 'Double-clic : nouvel ordre ici · 3 clics : clôturer la position la plus perdante'
        : 'Double-clic : déplacer l’entrée ici',
      cls: '-hint'
    })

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
  placeEntry(price: number, side: PositionSide = this.side, withTargets = false) {
    const chart = this.getChart()
    // replaced position : none when "Nouveau" is checked, and never a position already TAKEN
    // (or tied to a real order) : a new # is created instead
    const active = this.position
    const locked =
      !!active &&
      (!!active.simTaken || active.status === 'pending' || active.status === 'open')
    const previous = this.addNew || locked ? null : active
    const position: Position = {
      id: previous ? previous.id : ++this.seq,
      tpAuto: false,
      slAuto: false,
      market: chart.mainIndex,
      side,
      leverage: sanitizeLeverage(this.leverage, 10),
      margin: sanitizeMargin(this.margin, 100),
      currency: this.currency,
      entry: this.roundPrice(price),
      tp: null,
      sl: null,
      // an order still waiting keeps its connector reference (the bridge replaces it) ; an open position stays as it is
      ref: previous && previous.status !== 'open' ? previous.ref : undefined,
      status: previous && previous.status !== 'open' ? previous.status : undefined
    }

    // a TP / SL placed by hand never moves with the entry
    if (previous) {
      if (previous.tp && !previous.tpAuto) {
        position.tp = previous.tp
      }

      if (previous.sl && !previous.slAuto) {
        position.sl = previous.sl
      }
    }

    if (withTargets) {
      const targets = this.defaultTargets(this.setupOf(position))

      if (position.tp === null) {
        position.tp = this.roundPrice(targets.tp)
        position.tpAuto = true
      }

      if (position.sl === null) {
        position.sl = this.roundPrice(targets.sl)
        position.slAuto = true
      }
    }

    this.positions = previous
      ? this.positions.map(item => (item.id === previous.id ? position : item))
      : this.positions.concat(position)
    this.activeId = position.id
    this.armed = null
  }

  /** default TP (in favour, tpPct %) and SL (against, slPct %) of price away from the entry */
  defaultTargets(setup: PositionSetup) {
    const dir = setup.side === 'buy' ? 1 : -1

    return {
      tp: setup.entry * (1 + (dir * this.tpPct) / 100),
      sl: Math.max(setup.entry * (1 - (dir * this.slPct) / 100), setup.entry * 1e-9)
    }
  }

  pctVsLast(price: number, last: number): number {
    return percentFrom(price, last)
  }

  // ---- mouse mode : menu next to the cursor

  suggestChoice(cursor: Cursor): Choice {
    const position = this.position

    if (!position) {
      // above the current price : sell, below : buy
      return cursor.last
        ? cursor.price > cursor.last
          ? 'sell'
          : 'buy'
        : cursor.y < this.plot.height / 2
        ? 'sell'
        : 'buy'
    }

    const dir = position.side === 'buy' ? 1 : -1

    // on the profitable side of the entry : TP, otherwise SL
    return (cursor.price - position.entry) * dir > 0 ? 'tp' : 'sl'
  }

  openDraft(cursor: Cursor) {
    this.draft = {
      price: this.roundPrice(cursor.price),
      last: cursor.last,
      x: cursor.x,
      y: cursor.y,
      suggested: this.suggestChoice(cursor),
      targetId: null,
      hover: null
    }
  }

  closeDraft() {
    this.draft = null
  }

  applyChoice(choice: Choice) {
    const draft = this.draft

    if (!draft) {
      return
    }

    if (choice === 'tp' || choice === 'sl') {
      this.placeTarget(
        choice,
        draft.price,
        draft.targetId !== null ? draft.targetId : undefined
      )
    } else {
      if (
        draft.targetId !== null &&
        this.positions.some(item => item.id === draft.targetId)
      ) {
        this.activeId = draft.targetId
      }

      this.placeEntry(draft.price, choice, true)
      this.side = choice
      this.saveSettings()
    }

    this.draft = null
  }

  placeTarget(kind: 'tp' | 'sl', price: number, targetId?: number) {
    if (!this.positions.length) {
      return
    }

    // the 1st TP (SL) placed goes to the 1st position that has none,
    // when every position has one it goes to the active position
    const id =
      targetId !== undefined &&
      this.positions.some(item => item.id === targetId)
        ? targetId
        : this.resolveTarget(kind)

    this.activeId = id
    this.positions = this.positions.map(item =>
      item.id === id
        ? {
            ...item,
            [kind]: this.roundPrice(price),
            [kind === 'tp' ? 'tpAuto' : 'slAuto']: false
          }
        : item
    )
    this.armed = null
  }

  roundPrice(price: number): number {
    const rounded = +this.fmtPrice(price)

    return isFinite(rounded) && rounded > 0 ? rounded : price
  }

  /** removes the active position */
  clearPosition() {
    const id = this.activeId

    this.positions = this.positions.filter(item => item.id !== id)
    this.activeId = this.positions.length
      ? this.positions[this.positions.length - 1].id
      : 0
    this.armed = null
    this.draft = null
  }

  /** closes the active simulated position at the market price : gain / loss goes to the available balance at once */
  closeAtMarket(target?: Position) {
    const item = target || this.position

    if (!item) {
      return
    }

    if (item.status === 'pending' || item.status === 'open') {
      this.showNotice('Position liée à un ordre réel : fermez-la dans aggr-bridge (Positions & ordres)')
      return
    }

    const chart = this.getChart()
    const price = chart ? +chart.getPrice() || 0 : 0

    this.removeSim(item, item.simTaken ? price : 0)
  }

  /** removes a simulated position ; with an exit price the gain / loss is realised in the available balance */
  removeSim(item: Position, exit: number) {
    let pnl = 0

    if (exit) {
      pnl = evaluate(this.setupOf(item), exit).pnl
      this.balance = Math.round((this.balance + pnl) * 100) / 100
      this.saveSettings()
    }

    if (item.ref) {
      this.replacedRefs.add(item.ref)
    }

    this.positions = this.positions.filter(other => other.id !== item.id)

    if (this.activeId === item.id) {
      this.activeId = this.positions.length
        ? this.positions[this.positions.length - 1].id
        : 0
    }

    this.armed = null
    this.draft = null
    this.showNotice(
      exit
        ? `Clôturé au marché · SIM ${this.fmtMoney(pnl)} ${item.currency} · Dispo ${this.fmtNumber(this.balance)}`
        : 'Position supprimée'
    )
  }

  /** orders from the bridge (delete / close at market a simulated position) */
  runCommands(commands: any[]) {
    for (const command of commands) {
      const item = this.positions.find(
        other =>
          (!!command.ref && other.ref === command.ref) ||
          (!!command.key && this.keyOf(other) === command.key)
      )

      if (!item || item.status === 'pending' || item.status === 'open') {
        continue
      }

      const chart = this.getChart()
      const price = chart ? +chart.getPrice() || 0 : 0

      this.removeSim(item, command.op === 'close' && item.simTaken ? price : 0)
    }
  }

  clearAll() {
    this.positions = []
    this.activeId = 0
    this.armed = null
    this.draft = null
  }

  /**
   * Simulation engine : a position is « taken » when the market reaches its entry, and closed when it reaches its
   * TP / SL / liquidation (available balance updated). It looks at the HIGH and LOW printed since the previous check,
   * not only at the last price : a wick can come and go between two frames, or while this tab is hidden.
   */
  simCheck() {
    const chart = this.getChart()

    if (!chart) {
      return
    }

    const price = +chart.getPrice() || 0

    if (!price) {
      return
    }

    // extremes since the previous check (kept up to date even with no position, so a stale high never counts)
    let hi = price
    let lo = price
    const bar =
      chart.activeRenderer &&
      chart.activeRenderer.series &&
      chart.activeRenderer.series.price

    if (bar && +bar.high > 0 && +bar.low > 0) {
      if (bar.time !== this.simBarTime) {
        hi = Math.max(price, +bar.high)
        lo = Math.min(price, +bar.low)
      } else {
        if (+bar.high > this.simBarHigh) {
          hi = Math.max(hi, +bar.high)
        }
        if (+bar.low < this.simBarLow) {
          lo = Math.min(lo, +bar.low)
        }
      }

      this.simBarTime = bar.time
      this.simBarHigh = +bar.high
      this.simBarLow = +bar.low
    }

    if (!this.enabled || !this.positions.length) {
      return
    }

    // 1. taken : the price reached the entry (nothing is sent to the exchange)
    const reached = this.positions.filter(
      item =>
        !item.simTaken &&
        item.status !== 'pending' &&
        item.status !== 'open' &&
        (item.side === 'buy' ? lo <= item.entry : hi >= item.entry)
    )
    const justTaken = reached.map(item => item.id)

    if (reached.length) {
      this.positions = this.positions.map(item =>
        justTaken.indexOf(item.id) !== -1 ? { ...item, simTaken: true } : item
      )
      this.showNotice(
        `${reached[0].side === 'buy' ? 'Achat pris' : 'Vente prise'} à ${this.fmtPrice(
          reached[0].entry
        )} · SIMULATION (OKX non contacté)`
      )
    }

    // 2. closed : TP / SL / liquidation reached (stop first when both were touched in the same interval)
    const closures: { item: Position; kind: string; pnl: number }[] = []

    for (const item of this.positions) {
      if (item.status === 'pending' || item.status === 'open' || !item.simTaken) {
        continue
      }

      // just taken in this very check : only the last price counts, the order of the wicks is unknown
      const fresh = justTaken.indexOf(item.id) !== -1
      const high = fresh ? price : hi
      const low = fresh ? price : lo
      const worst = item.side === 'buy' ? low : high
      const best = item.side === 'buy' ? high : low
      const dir = item.side === 'buy' ? 1 : -1
      const setup = this.setupOf(item)
      const liquidation = liquidationPrice(setup)

      if (item.sl && dir * (worst - item.sl) <= 0) {
        closures.push({ item, kind: 'SL', pnl: evaluate(setup, item.sl).pnl })
      } else if (liquidation && dir * (worst - liquidation) <= 0) {
        closures.push({ item, kind: 'LIQ', pnl: -item.margin })
      } else if (item.tp && dir * (best - item.tp) >= 0) {
        closures.push({ item, kind: 'TP', pnl: evaluate(setup, item.tp).pnl })
      }
    }

    if (!closures.length) {
      return
    }

    const gone = closures.map(closure => closure.item.id)
    let total = 0

    for (const closure of closures) {
      total += closure.pnl

      if (closure.item.ref) {
        this.replacedRefs.add(closure.item.ref)
      }
    }

    this.balance = Math.round((this.balance + total) * 100) / 100
    this.positions = this.positions.filter(item => gone.indexOf(item.id) === -1)

    if (gone.indexOf(this.activeId) !== -1) {
      this.activeId = this.positions.length
        ? this.positions[this.positions.length - 1].id
        : 0
    }

    this.saveSettings()
    this.showNotice(
      closures
        .map(
          closure =>
            `${
              closure.kind === 'TP'
                ? 'TP atteint'
                : closure.kind === 'SL'
                ? 'SL atteint'
                : 'Liquidation'
            } · SIM ${this.fmtMoney(closure.pnl)} ${closure.item.currency}`
        )
        .join(' · ') + ` · Dispo ${this.fmtNumber(this.balance)}`
    )
  }

  /** gain / loss of a taken position at the current price (sent to the bridge table) */
  livePnl(item: Position, price: number) {
    const taken =
      item.status === 'open' ||
      (item.status !== 'pending' && !!item.simTaken)

    if (!taken || !price) {
      return {}
    }

    const live = evaluate(this.setupOf(item), price)

    return {
      pnl: Math.round(live.pnl * 10000) / 10000,
      roe: Math.round(live.roe * 100) / 100
    }
  }

  /** every second : the bridge table shows the gain / loss in real time (never triggers trading) */
  pushLive() {
    const chart = this.getChart()

    if (
      !this.linked ||
      !this.pulled ||
      this.pushing ||
      this.syncTimeout ||
      !chart ||
      !this.positions.some(item => item.status === 'open' || item.simTaken)
    ) {
      return
    }

    const price = +chart.getPrice() || 0

    if (!price || (price === this.liveSentPrice && Date.now() - this.liveSentAt < 10000)) {
      return
    }

    this.liveSentPrice = price
    this.liveSentAt = Date.now()
    this.sendToBridge(false, true, true)
  }

  readToken(): string {
    try {
      return localStorage.getItem(BRIDGE_TOKEN_KEY) || ''
    } catch (error) {
      return '' // storage blocked : the token is asked every time
    }
  }

  writeToken(token: string, remove = false) {
    try {
      if (remove) {
        localStorage.removeItem(BRIDGE_TOKEN_KEY)
      } else {
        localStorage.setItem(BRIDGE_TOKEN_KEY, token)
      }
    } catch (error) {
      // ignore
    }
  }

  /** warning shown at most every 20 s (Auto polls the connector all the time) */
  warn(message: string) {
    if (Date.now() - this.lastWarn > 20000) {
      this.lastWarn = Date.now()
      this.showNotice(message)
    }
  }

  /**
   * Sends the simulated positions (#1 ... #n, same order as the labels) to the
   * local aggr-bridge program, then reads back what it holds (orders prepared in
   * its Trader tab, and in Auto mode the real state of the exchange account).
   * silent = automatic push (Auto) : no prompt.
   */
  async sendToBridge(retry: any = true, silent = false, live = false) {
    const chart = this.getChart()

    // nothing to send : connect (the token is asked once) and read what the bridge holds
    if (!this.positions.length && !silent) {
      if (!this.readToken()) {
        const typed = (
          window.prompt(
            'Jeton aggr-bridge (onglet Réglages du connecteur, à coller une seule fois) :'
          ) || ''
        ).trim()

        if (!typed) {
          return
        }

        this.writeToken(typed)
      }

      this.openStream()
      await this.pullFromBridge(true)
      return
    }

    let token = this.readToken()

    if (!token && silent) {
      this.showNotice('Auto : jeton aggr-bridge manquant, cliquez une fois sur Bridge')
      this.stopAuto()
      return
    }

    if (!token) {
      token = (
        window.prompt(
          'Jeton aggr-bridge (onglet Réglages du connecteur, à coller une seule fois) :'
        ) || ''
      ).trim()

      if (!token) {
        return
      }
    }

    const last = chart ? +chart.getPrice() || 0 : 0
    const payload = {
      positions: this.payloadPositions().map((item, index) => ({
        ...item,
        ...this.livePnl(this.positions[index], last)
      })),
      last,
      // only the gain / loss changed : the bridge refreshes its table and does not run its trading sync
      live,
      market: chart ? chart.mainIndex : '',
      // real markets of the chart (OKEX:BTW-USDT-SWAP ...) : the bridge finds the exchange instrument there
      markets: chart ? Object.keys(chart.marketsFilters || {}) : [],
      // deletions are only understood once the bridge state has been read
      sync: this.pulled,
      // the account only trades when « Auto » is checked here AND enabled in the bridge settings
      trade: this.autoSync,
      // simulated available balance (moves when a TP / SL is reached)
      balance: this.balance,
      balanceCcy: this.currency
    }

    this.pushing = true
    try {
      const response = await fetch(BRIDGE_URL + '/api/aggr/positions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bridge-Token': token
        },
        body: JSON.stringify(payload)
      })

      if (response.status === 401) {
        this.writeToken('', true)
        this.closeStream()

        if (retry && !silent) {
          return this.sendToBridge(false)
        }

        this.showNotice('Jeton refusé par le connecteur')
        return
      }

      if (response.status === 423) {
        this.showNotice('Connecteur verrouillé : entrez le mot de passe')
        return
      }

      if (!response.ok) {
        this.showNotice('Connecteur : erreur ' + response.status)
        return
      }

      this.writeToken(token)
      this.openStream()
      this.lastChange = Date.now()

      if (!silent) {
        this.showNotice(
          `${payload.positions.length} position(s) envoyée(s) au connecteur`
        )
        // read back right away (orders prepared in the bridge Trader tab)
        window.setTimeout(() => this.pullFromBridge(true), 600)
      }
    } catch (error) {
      this.warn('Connecteur injoignable (aggr-bridge est-il lancé ?)')
    } finally {
      this.pushing = false
    }
  }

  /**
   * Reads /api/aggr/sync : orders prepared in the bridge (b-…) and, when the
   * connector is in automatic mode, the orders / positions of the exchange account.
   */
  async pullFromBridge(manual = false) {
    if (this.pulling) {
      // a signal arrived while reading : read again right after (never lose an event)
      this.pullAgain = true
      return
    }

    const token = this.readToken()
    if (!token) {
      if (manual) {
        this.showNotice('Cliquez d’abord sur Bridge pour saisir le jeton')
      } else {
        this.warn('Auto : jeton aggr-bridge manquant, cliquez une fois sur Bridge')
      }
      return
    }

    this.pulling = true
    try {
      const response = await fetch(BRIDGE_URL + '/api/aggr/sync', {
        headers: { 'X-Bridge-Token': token }
      })

      if (response.status === 401) {
        this.writeToken('', true)
        this.warn('Jeton refusé par le connecteur')
        return
      }

      if (response.status === 423) {
        this.warn('Connecteur verrouillé : entrez le mot de passe')
        return
      }

      if (!response.ok) {
        this.warn('Connecteur : erreur ' + response.status)
        return
      }

      const data = await response.json()

      // a local change is on its way : the answer may be older than it
      const busy =
        this.pushing ||
        !!this.syncTimeout ||
        (!manual && Date.now() - this.lastChange < 600)

      if (manual) {
        this.showNotice(
          (data.items || []).length
            ? 'Connecté au connecteur'
            : 'Connecté au connecteur : rien à recevoir pour le moment'
        )
      }

      if (busy && !manual) {
        // a local change is on its way : read again just after it settled
        this.schedulePull(2700)
      }

      if (!busy) {
        this.runCommands(data.commands || [])
        this.applyRemote(data)

        // the bridge state is known : local changes may now be pushed. The mirror never depends on
        // the account : « Auto » (trade) with no account / a connector error only means nothing gets traded
        if (!this.pulled) {
          this.pulled = true
          // publish what is already drawn, so the bridge shows #1, #2 ... at once
          this.pushSoon()
        }
      }

      if (this.autoSync) {
        const messages = Object.values(data.errors || {}) as string[]
        if (data.error) {
          this.warn('Connecteur : ' + data.error)
        } else if (messages.length) {
          this.warn('Connecteur : ' + messages[0])
        } else if (!data.autoSync) {
          this.warn('Connecteur : activez la synchronisation automatique (Réglages)')
        }
      }
    } catch (error) {
      if (manual) {
        this.showNotice('Connecteur injoignable (aggr-bridge est-il lancé ?)')
      } else {
        this.warn('Connecteur injoignable (aggr-bridge est-il lancé ?)')
      }
    } finally {
      this.pulling = false

      if (this.pullAgain) {
        this.pullAgain = false
        this.pullFromBridge()
      }
    }
  }

  schedulePull(delay: number) {
    window.clearTimeout(this.pullTimer)
    this.pullTimer = window.setTimeout(() => this.pullFromBridge(), delay)
  }

  /** merges the connector state into the simulated positions (only the chart market) */
  applyRemote(data: any) {
    const chart = this.getChart()
    if (!chart) {
      return
    }

    const market = chart.mainIndex
    const last = +chart.getPrice() || 0
    // the bridge says « OKEX:BTW-USDT-SWAP », the chart says « BTWUSD » : same pair
    const items: any[] = (data.items || []).filter(
      (item: any) => bridgePairKey(item.market) === bridgePairKey(market)
    )
    const known = new Set<string>()
    let next = this.positions.slice()
    let changed = false

    for (const remote of items) {
      known.add(remote.ref)

      if (this.replacedRefs.has(remote.ref)) {
        continue
      }

      const index = next.findIndex(
        item =>
          item.ref === remote.ref ||
          (!!remote.key && this.keyOf(item) === remote.key)
      )

      const values = {
        side: remote.side,
        leverage: remote.leverage || 10,
        margin: remote.margin,
        entry: remote.entry > 0 ? remote.entry : last,
        tp: remote.tp > 0 ? remote.tp : null,
        sl: remote.sl > 0 ? remote.sl : null,
        ref: remote.ref,
        status: remote.status
      }

      if (index < 0) {
        next.push({
          id: ++this.seq,
          tpAuto: false,
          slAuto: false,
          market,
          currency: remote.currency || this.currency,
          ...values
        } as Position)
        changed = true
        continue
      }

      const local = next[index]

      if (local.status === 'pending' && values.status === 'open') {
        this.showNotice(
          `${values.side === 'buy' ? 'Achat pris' : 'Vente prise'} à ${this.fmtPrice(values.entry)}`
        )
      }

      if (
        local.side !== values.side ||
        local.leverage !== values.leverage ||
        local.margin !== values.margin ||
        local.entry !== values.entry ||
        local.tp !== values.tp ||
        local.sl !== values.sl ||
        local.ref !== values.ref ||
        local.status !== values.status
      ) {
        next[index] = {
          ...local,
          ...values,
          tpAuto: local.tp === values.tp ? local.tpAuto : false,
          slAuto: local.sl === values.sl ? local.slAuto : false
        }
        changed = true
      }
    }

    // gone from the exchange (filled then closed, cancelled by hand ...) : removed here too.
    // Orders prepared in the bridge (b-…) are only removed by the user.
    if (data.autoSync && !data.error) {
      const kept = next.filter(
        item => !item.ref || item.ref.startsWith('b-') || known.has(item.ref)
      )
      if (kept.length !== next.length) {
        next = kept
        changed = true
      }
    }

    if (!changed) {
      return
    }

    this.positions = next
    if (!next.some(item => item.id === this.activeId)) {
      this.activeId = next.length ? next[next.length - 1].id : 0
    }

    // what comes from the connector is not a local change : never sent back
    this.lastSig = this.payloadSignature()
  }

  onActiveChange(event: Event) {
    this.activeId = +(event.target as HTMLSelectElement).value || this.activeId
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

    // the connector must know which market this chart shows
    if (this.stream && this.streamMarket !== String(chart.mainIndex || '')) {
      this.openStream()
    }

    // the simulated position belongs to one market
    if (
      this.positions.length &&
      this.positions.some(item => item.market !== chart.mainIndex)
    ) {
      // switching chart is not a deletion : nothing is sent until the new market has been read again
      this.pulled = false
      this.lastSig = ''
      this.lastChange = 0
      this.clearAll()
    }

    // also runs on a timer (see simCheck) : a hidden tab stops requestAnimationFrame
    this.simCheck()

    const lines: RenderedLine[] = []
    if (this.enabled) {
      const several = this.positions.length > 1

      for (const position of this.positions) {
        const index = this.positions.indexOf(position)
        const opacity = Math.max(MIN_OPACITY, 1 - index * OPACITY_STEP)
        // labels : 1st at the left, 2nd 100px further, ... the last ones stack up at the right
        const labelLeft = Math.min(8 + index * LABEL_STEP, Math.max(8, plot.width - 280))
        const entryColor = ENTRY_PALETTE[index % ENTRY_PALETTE.length]
        const add = (
          key: string,
          price: number,
          color: string,
          dashed: boolean,
          label: string,
          labelColor?: string,
          dotted?: boolean,
          bare?: boolean,
          alignRight?: boolean
        ) => {
          const y = api.priceToCoordinate(price) as number | null

          if (y !== null && typeof y !== 'undefined') {
            lines.push({
              key,
              y,
              color,
              dashed,
              dotted,
              bare,
              label,
              labelColor,
              opacity,
              labelLeft: alignRight ? null : labelLeft
            })
          }
        }
        const setup = this.setupOf(position)
        const key = String(position.id)
        const tag = several ? `#${index + 1} ` : ''

        // real : an order of the exchange account (status comes from the connector, Auto mode)
        // simulation : taken as soon as the market price reaches the entry, the exchange is never contacted
        const real = position.status === 'pending' || position.status === 'open'
        const taken = real ? position.status === 'open' : !!position.simTaken
        const simTag = real ? '' : ' · SIM'
        const state = taken
          ? (position.side === 'buy' ? '✔ ACHAT PRIS' : '✔ VENTE PRISE') + simTag + ' · '
          : real
          ? '⏳ EN ATTENTE · '
          : '⏳ EN ATTENTE · SIM · '

        add(
          key + ':entry',
          position.entry,
          entryColor,
          false,
          `${tag}${state}${this.sideLabel(position.side)} ×${position.leverage} · ${this.fmtPrice(
            position.entry
          )} · ${this.fmtNumber(position.margin)} ${position.currency} · ${this.fmtQty(
            (position.margin * position.leverage) / position.entry
          )} ${this.baseSymbol}`
        )

        // taken position : only a small figure next to it, « #3 SIM +2,5 » (no line, no coloured band)
        const now = +chart.getPrice() || 0
        if (taken && now > 0) {
          const live = evaluate(setup, now)

          add(
            key + ':pnl',
            position.entry,
            live.pnl >= 0 ? COLORS.takeProfit : COLORS.stopLoss,
            false,
            `${tag}${real ? '' : 'SIM '}${this.fmtMoney(live.pnl)}`,
            undefined,
            false,
            true,
            true
          )
        }

        const liquidation = liquidationPrice(setup)
        const dangerPrice =
          position.entry - DANGER_RATIO * (position.entry - liquidation)

        add(
          key + ':danger',
          dangerPrice,
          COLORS.danger,
          true,
          `${tag}DANGER ${this.fmtPrice(dangerPrice)}`
        )
        add(
          key + ':liquidation',
          liquidation,
          COLORS.liquidation,
          true,
          `${tag}LIQ ${this.fmtPrice(liquidation)} (${this.fmtPct(
            liquidationPct(setup)
          )})`
        )

        if (position.tp) {
          const result = evaluate(setup, position.tp)

          add(
            key + ':tp',
            position.tp,
            entryColor,
            false,
            `${tag}TP ${this.fmtPrice(position.tp)} (${this.fmtPct(
              result.pricePct
            )} prix) · ${this.fmtMoney(result.pnl)} ${position.currency} (${this.fmtPct(
              result.roe
            )} marge, ×${position.leverage})`,
            COLORS.takeProfit,
            true
          )
        }

        if (position.sl) {
          const result = evaluate(setup, position.sl)

          add(
            key + ':sl',
            position.sl,
            entryColor,
            false,
            `${tag}SL ${this.fmtPrice(position.sl)} (${this.fmtPct(
              result.pricePct
            )} prix) · ${this.fmtMoney(result.pnl)} ${position.currency} (${this.fmtPct(
              result.roe
            )} marge, ×${position.leverage})`,
            COLORS.stopLoss,
            true
          )
        }
      }
    }

    if (this.draft && this.enabled) {
      const y = api.priceToCoordinate(this.draft.price) as number | null

      if (y !== null && typeof y !== 'undefined') {
        lines.push({
          key: 'draft',
          y,
          color: COLORS.draft,
          dashed: true,
          opacity: 1,
          labelLeft: null,
          label: this.fmtPrice(this.draft.price)
        })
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
        .map(line => `${line.key}:${Math.round(line.y * 2) / 2}:${line.label}:${line.opacity}:${line.labelLeft}`)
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
    element.addEventListener('click', this.onClickCount, true)
    element.addEventListener('dblclick', this.onDoubleClick, true)
    element.addEventListener('mousedown', this.onMouseDown, true)
    element.addEventListener('mouseup', this.onMouseUp, true)
    element.addEventListener('auxclick', this.onMouseUp, true)
  }

  unbind() {
    if (!this.boundEl) {
      return
    }

    this.boundEl.removeEventListener('mousemove', this.onMouseMove, true)
    this.boundEl.removeEventListener('mouseleave', this.onMouseLeave, true)
    this.boundEl.removeEventListener('click', this.onClickCount, true)
    this.boundEl.removeEventListener('dblclick', this.onDoubleClick, true)
    this.boundEl.removeEventListener('mousedown', this.onMouseDown, true)
    this.boundEl.removeEventListener('mouseup', this.onMouseUp, true)
    this.boundEl.removeEventListener('auxclick', this.onMouseUp, true)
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

  /** true when the event comes from the toolbar or the menu, not from the plot */
  isOverUi(event: MouseEvent): boolean {
    const target = event.target as HTMLElement

    return !!(
      target &&
      target.closest &&
      target.closest('.chart-position__bar, .chart-position__panel')
    )
  }

  /** a double click selects text : not wanted here */
  onDoubleClick(event: MouseEvent) {
    if (!this.enabled || this.disabled || this.isOverUi(event)) {
      return
    }

    const cursor = this.readPointer(event)

    if (cursor && cursor.inside) {
      event.preventDefault()

      if (window.getSelection) {
        window.getSelection().removeAllRanges()
      }
    }
  }

  /**
   * double click = place (after a short wait, to tell it from a triple click),
   * triple click = close the active position at market
   */
  onClickCount(event: MouseEvent) {
    if (
      !this.enabled ||
      this.hideAll ||
      this.disabled ||
      event.button !== 0 ||
      this.isOverUi(event)
    ) {
      return
    }

    const cursor = this.readPointer(event)

    if (!cursor || !cursor.inside) {
      return
    }

    if (event.detail === 2) {
      window.clearTimeout(this.placeTimer)
      this.placeTimer = window.setTimeout(() => {
        this.placeTimer = 0
        this.doPlace(cursor)
      }, 400)
    } else if (event.detail === 3) {
      window.clearTimeout(this.placeTimer)
      this.placeTimer = 0
      event.preventDefault()
      this.closeWorst()
    }
  }

  /**
   * triple click : closes at market the TAKEN position that loses the most at the
   * current price (positions still waiting for their entry have no loss yet)
   */
  closeWorst() {
    const chart = this.getChart()
    const price = chart ? +chart.getPrice() || 0 : 0
    let worst: Position | null = null
    let worstPnl = 0

    if (price) {
      for (const item of this.positions) {
        const taken = item.status === 'open' || (item.status !== 'pending' && !!item.simTaken)

        if (!taken) {
          continue
        }

        const pnl = evaluate(this.setupOf(item), price).pnl

        if (pnl < worstPnl) {
          worst = item
          worstPnl = pnl
        }
      }
    }

    if (!worst) {
      this.showNotice('Aucune position perdante à clôturer')
      return
    }

    this.closeAtMarket(worst)
  }

  doPlace(cursor: Cursor) {
    if (!this.enabled || this.disabled) {
      return
    }

    if (this.mouseMode) {
      this.openDraft(cursor)
    } else if (this.armed) {
      this.placeTarget(this.armed, cursor.price)
    } else {
      this.placeEntry(cursor.price)
    }
  }

  /** wheel click = take at market ; side buttons 3 / 4 = move the nearest TP / SL to the mouse */
  onMouseDown(event: MouseEvent) {
    if (
      !this.enabled ||
      this.hideAll ||
      this.disabled ||
      this.isOverUi(event) ||
      (event.button !== 1 && event.button !== 3 && event.button !== 4)
    ) {
      return
    }

    const cursor = this.readPointer(event)

    if (!cursor || !cursor.inside) {
      return
    }

    // no auto-scroll on the wheel click, no browser « back » on the side buttons
    event.preventDefault()
    event.stopPropagation()

    if (event.button === 1) {
      this.takeAtMarket()
    } else {
      this.moveNearestTarget(cursor)
    }
  }

  /** the browser navigates on mouse up : block it for the buttons used above */
  onMouseUp(event: MouseEvent) {
    if (
      !this.enabled ||
      this.disabled ||
      this.isOverUi(event) ||
      (event.button !== 1 && event.button !== 3 && event.button !== 4)
    ) {
      return
    }

    const cursor = this.readPointer(event)

    if (cursor && cursor.inside) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  /** new position at the current market price : it is taken at once */
  takeAtMarket() {
    const chart = this.getChart()
    const price = chart ? +chart.getPrice() || 0 : 0

    if (!price) {
      return
    }

    this.placeEntry(price, this.side, this.mouseMode)
  }

  /** moves the TP or SL (of any position) that is nearest to the mouse, to the mouse price */
  moveNearestTarget(cursor: Cursor) {
    const chart = this.getChart()
    const api = chart && chart.getPriceApi()

    if (!api) {
      return
    }

    let best: { id: number; kind: 'tp' | 'sl'; distance: number } | null = null

    for (const item of this.positions) {
      for (const kind of ['tp', 'sl'] as ('tp' | 'sl')[]) {
        const value = item[kind]
        const y = value ? (api.priceToCoordinate(value) as number | null) : null

        if (y === null || typeof y === 'undefined') {
          continue
        }

        const distance = Math.abs(y - cursor.y)

        if (!best || distance < best.distance) {
          best = { id: item.id, kind, distance }
        }
      }
    }

    if (!best) {
      this.showNotice('Aucun TP / SL à déplacer')
      return
    }

    this.placeTarget(best.kind, cursor.price, best.id)
  }

  onKeyDown(event: KeyboardEvent) {
    if (this.draft && event.key === 'Escape') {
      this.draft = null
      return
    }

    if (
      !this.enabled ||
      this.hideAll ||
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
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 3px 6px;
    border-radius: 4px;
    background: rgba(17, 20, 30, 0.88);
    color: #d8dce6;
    white-space: nowrap;
    pointer-events: auto;
    z-index: 3;
  }

  &__barrow {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  &__slider {
    width: 110px;
  }

  &__summary {
    opacity: 0.85;

    &.-warn {
      color: #ffb300;
    }
  }

  &__btn {
    padding: 2px 8px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 3px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;

    &:disabled {
      opacity: 0.35;
      cursor: default;
    }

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

  &__link {
    opacity: 0.35;
    color: #9e9e9e;

    &.-on {
      opacity: 1;
      color: #00c853;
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

    /* TP / SL : widely spaced dashes in the position color */
    &.-dotted {
      border-top: 0;
      height: 2px;
      margin-top: -1px;
      background: repeating-linear-gradient(
        90deg,
        currentColor 0,
        currentColor 12px,
        transparent 12px,
        transparent 22px
      );
    }
  }

  /* label only (small gain / loss figure next to a position) */
  &__line.-bare {
    border-top: 0;
    background: none;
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

  &__panel {
    position: absolute;
    width: 270px;
    padding: 6px 8px;
    border-radius: 4px;
    background: rgba(17, 20, 30, 0.95);
    border: 1px solid rgba(255, 255, 255, 0.18);
    color: #d8dce6;
    line-height: 1.45;
    pointer-events: auto;
    z-index: 4;
  }

  &__choices {
    display: flex;
    gap: 4px;
    margin: 4px 0;
  }

  &__close {
    float: right;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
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

<!-- not scoped : the bar lives inside the pane, whose hover state decides when it shows -->
<style lang="scss">
// like the indicator names : nothing is shown while the pointer is away from the pane
// (the bar stays while one of its fields has the keyboard focus)
.pane-chart:not(:hover) .chart-position__bar:not(:focus-within) {
  display: none !important;
}
</style>
