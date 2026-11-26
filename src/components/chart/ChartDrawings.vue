<template>
  <div class="chart-drawings" :style="rootStyle">
    <div v-if="hint" class="chart-drawings__hint">{{ hint }}</div>
    <svg
      ref="svg"
      class="chart-drawings__svg"
      :class="tool && '-drawing'"
      :style="plotStyle"
    >
      <g
        v-for="item in items"
        :key="item.id"
        class="chart-drawings__item"
        :class="item.id === selectedId && '-selected'"
        :style="{ color: item.color }"
      >
        <template v-if="item.type === 'trendline'">
          <line
            class="chart-drawings__hit"
            :x1="item.pts[0].x"
            :y1="item.pts[0].y"
            :x2="item.pts[1].x"
            :y2="item.pts[1].y"
            @pointerdown="onShapeDown($event, item)"
          />
          <line
            class="chart-drawings__shape"
            :x1="item.pts[0].x"
            :y1="item.pts[0].y"
            :x2="item.pts[1].x"
            :y2="item.pts[1].y"
            :stroke-width="item.lineWidth"
          />
        </template>

        <template v-else-if="item.type === 'horizontal'">
          <line
            class="chart-drawings__hit"
            x1="0"
            :x2="plot.width"
            :y1="item.pts[0].y"
            :y2="item.pts[0].y"
            @pointerdown="onShapeDown($event, item)"
          />
          <line
            class="chart-drawings__shape"
            x1="0"
            :x2="plot.width"
            :y1="item.pts[0].y"
            :y2="item.pts[0].y"
            :stroke-width="item.lineWidth"
          />
        </template>

        <template v-else-if="item.type === 'rectangle'">
          <rect
            class="chart-drawings__rect"
            :x="Math.min(item.pts[0].x, item.pts[1].x)"
            :y="Math.min(item.pts[0].y, item.pts[1].y)"
            :width="Math.abs(item.pts[1].x - item.pts[0].x)"
            :height="Math.abs(item.pts[1].y - item.pts[0].y)"
            :stroke-width="item.lineWidth"
            @pointerdown="onShapeDown($event, item)"
          />
        </template>

        <template v-if="item.id === selectedId">
          <circle
            v-for="(handle, index) in item.handles"
            :key="index"
            class="chart-drawings__handle"
            :cx="handle.x"
            :cy="handle.y"
            r="5"
            @pointerdown.stop="onHandleDown($event, item, index)"
          />
        </template>
      </g>

      <!-- captures pointer while a tool is selected -->
      <rect
        class="chart-drawings__capture"
        x="0"
        y="0"
        :width="plot.width"
        :height="plot.height"
        @pointerdown="onCaptureDown"
      />
    </svg>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { Time } from 'lightweight-charts'

import Chart from './chart'
import { ChartPaneState } from '@/store/panesSettings/chart'
import {
  Drawing,
  DrawingPoint,
  DrawingType,
  Pixel,
  DRAWING_LABELS,
  DRAWING_POINTS_COUNT,
  createDrawing,
  pixelDistance
} from './drawings/drawings'

interface RenderedDrawing {
  id: string
  type: DrawingType
  color: string
  lineWidth: number
  pts: Pixel[]
  handles: Pixel[]
}

interface Frame {
  left: number
  top: number
  width: number
  height: number
}

interface DragState {
  id: string
  mode: 'move' | 'point'
  pointIndex: number
  start: Pixel
  origins: Pixel[]
  points: DrawingPoint[]
  type: DrawingType
}

/**
 * Minimal distance (px) between the two anchors of a drawing created by drag
 */
const MIN_DRAG_DISTANCE = 4

@Component({
  name: 'ChartDrawings'
})
export default class ChartDrawings extends Vue {
  @Prop({ type: String, required: true }) paneId!: string
  /** function returning the chart controller (not reactive on purpose) */
  @Prop({ type: Function, required: true }) getChart!: () => Chart
  @Prop({ type: String, default: null }) tool!: DrawingType | null

  items: RenderedDrawing[] = []
  selectedId: string | null = null
  root: Frame = { left: 0, top: 0, width: 0, height: 0 }
  plot: Frame = { left: 0, top: 0, width: 0, height: 0 }

  private draft: Drawing | null = null
  private override: { id: string; points: DrawingPoint[] } | null = null
  private drag: DragState | null = null
  private raf = 0
  private signature = ''
  private stopDragListeners: (() => void) | null = null
  private captureEl: HTMLElement
  private onCapturePointer: (event: PointerEvent) => void
  private onCaptureMouse: (event: Event) => void

  $refs!: {
    svg: SVGSVGElement
  }

  get rootStyle() {
    return {
      top: this.root.top + 'px',
      left: this.root.left + 'px',
      width: this.root.width + 'px',
      height: this.root.height + 'px'
    }
  }

  get hint() {
    if (!this.tool) {
      return ''
    }

    return this.tool === 'horizontal'
      ? `${DRAWING_LABELS[this.tool]} : cliquez sur le graphique (Échap pour annuler)`
      : `${DRAWING_LABELS[this.tool]} : cliquez-glissez sur le graphique (Échap pour annuler)`
  }

  get plotStyle() {
    return {
      top: this.plot.top + 'px',
      left: this.plot.left + 'px',
      width: this.plot.width + 'px',
      height: this.plot.height + 'px'
    }
  }

  mounted() {
    this.raf = requestAnimationFrame(this.tick)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('pointerdown', this.onWindowPointerDown, true)
  }

  beforeDestroy() {
    cancelAnimationFrame(this.raf)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('pointerdown', this.onWindowPointerDown, true)
    this.unbindCapture()

    if (this.stopDragListeners) {
      this.stopDragListeners()
    }
  }

  @Watch('tool')
  onToolChanged() {
    this.cancelInteraction()
    this.selectedId = null

    if (this.tool) {
      this.bindCapture()
    } else {
      this.unbindCapture()
    }
  }

  /**
   * While a tool is active, intercept the pointer on the chart itself
   * (capture phase) so the chart never starts panning under the drawing.
   */
  bindCapture() {
    this.unbindCapture()

    const chart = this.getChart()
    const element = chart && chart.chartElement

    if (!element) {
      return
    }

    this.captureEl = element

    this.onCapturePointer = (event: PointerEvent) => {
      const rect = this.$refs.svg.getBoundingClientRect()

      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        return // price / time scales : let the chart handle it
      }

      event.stopPropagation()
      this.onCaptureDown(event)
    }

    this.onCaptureMouse = (event: Event) => {
      const rect = this.$refs.svg.getBoundingClientRect()
      const mouse = event as MouseEvent

      if (
        mouse.clientX >= rect.left &&
        mouse.clientX <= rect.right &&
        mouse.clientY >= rect.top &&
        mouse.clientY <= rect.bottom
      ) {
        event.stopPropagation()
        event.preventDefault()
      }
    }

    element.addEventListener('pointerdown', this.onCapturePointer, true)
    element.addEventListener('mousedown', this.onCaptureMouse, true)
  }

  unbindCapture() {
    if (!this.captureEl) {
      return
    }

    this.captureEl.removeEventListener(
      'pointerdown',
      this.onCapturePointer,
      true
    )
    this.captureEl.removeEventListener('mousedown', this.onCaptureMouse, true)
    this.captureEl = null
  }

  // ---------------------------------------------------------------------
  // rendering loop
  // ---------------------------------------------------------------------

  /**
   * Chart can be panned / zoomed / rescaled vertically in many ways
   * (and recreated on restart), so instead of listening to every possible
   * event we recompute pixel positions each frame and only touch the
   * component's data when something actually moved.
   */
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
    const timeScale = chart.chartInstance.timeScale()

    if (!canvas || !api || !timeScale) {
      return this.setFrame([], this.root, this.plot)
    }

    // layer sits next to the chart container (same offset parent)
    const root: Frame = {
      left: container.offsetLeft,
      top: container.offsetTop,
      width: container.offsetWidth,
      height: container.offsetHeight
    }

    // plot area (without price / time scales)
    const containerRect = container.getBoundingClientRect()
    const canvasRect = canvas.getBoundingClientRect()
    const plot: Frame = {
      left: Math.round(canvasRect.left - containerRect.left),
      top: Math.round(canvasRect.top - containerRect.top),
      width: Math.round(canvasRect.width),
      height: Math.round(canvasRect.height)
    }

    const state = this.$store.state[this.paneId] as ChartPaneState
    const timeframe = state.timeframe
    const market = chart.mainIndex

    const drawings: Drawing[] = (state.drawings || []).filter(
      drawing => drawing.market === market
    )

    if (this.draft) {
      drawings.push(this.draft)
    }

    const items: RenderedDrawing[] = []

    for (const drawing of drawings) {
      const points =
        this.override && this.override.id === drawing.id
          ? this.override.points
          : drawing.points

      if (points.length !== DRAWING_POINTS_COUNT[drawing.type]) {
        // corrupted / unknown drawing
        continue
      }

      const pts: Pixel[] = []

      for (const point of points) {
        const y = api.priceToCoordinate(point.price) as number | null

        if (y === null || typeof y === 'undefined') {
          break
        }

        if (drawing.type === 'horizontal') {
          pts.push({ x: 0, y })
          continue
        }

        const x = this.timeToX(point.time, timeScale, timeframe)

        if (x === null || typeof x === 'undefined') {
          break
        }

        pts.push({ x, y })
      }

      if (pts.length !== points.length) {
        // anchor is outside of loaded data (or price scale not ready)
        continue
      }

      items.push({
        id: drawing.id,
        type: drawing.type,
        color: drawing.color,
        lineWidth: drawing.lineWidth,
        pts,
        handles:
          drawing.type === 'horizontal'
            ? [{ x: Math.max(20, plot.width - 40), y: pts[0].y }]
            : pts
      })
    }

    this.setFrame(items, root, plot)
  }

  setFrame(items: RenderedDrawing[], root: Frame, plot: Frame) {
    const round = (n: number) => Math.round(n * 2) / 2

    const signature =
      [root.left, root.top, root.width, root.height].join(',') +
      '|' +
      [plot.left, plot.top, plot.width, plot.height].join(',') +
      '|' +
      items
        .map(
          item =>
            `${item.id}:${item.type}:${item.color}:${item.lineWidth}:` +
            item.pts.map(p => round(p.x) + ',' + round(p.y)).join(';')
        )
        .join('#')

    if (signature === this.signature) {
      return
    }

    this.signature = signature
    this.items = items
    this.root = root
    this.plot = plot
  }

  // ---------------------------------------------------------------------
  // coordinates helpers
  // ---------------------------------------------------------------------

  /**
   * Pointer position relative to the plot area
   */
  eventToPixel(event: PointerEvent, clamp = true): Pixel {
    const rect = this.$refs.svg.getBoundingClientRect()
    let x = event.clientX - rect.left
    let y = event.clientY - rect.top

    if (clamp) {
      x = Math.max(0, Math.min(rect.width, x))
      y = Math.max(0, Math.min(rect.height, y))
    }

    return { x, y }
  }

  /**
   * Bars used to convert time <-> pixel outside of the loaded data
   * (first / last visible bar, in the chart's own time values)
   */
  getTimeRefs(timeScale): { time: number; logical: number; x: number }[] {
    const range = timeScale.getVisibleRange() as {
      from: number
      to: number
    } | null

    if (!range) {
      return []
    }

    const refs = []

    for (const time of [range.from, range.to]) {
      const x = timeScale.timeToCoordinate(time as Time)
      const logical = x === null ? null : timeScale.coordinateToLogical(x)

      if (x !== null && logical !== null && typeof logical !== 'undefined') {
        refs.push({ time: +time, logical: +logical, x: +x })
      }
    }

    return refs
  }

  /**
   * pixel -> time. Works anywhere on the plot : outside of the loaded bars the
   * time is extrapolated from the closest visible bar.
   */
  xToTime(x: number, timeScale, timeframe: number): number | null {
    const direct = timeScale.coordinateToTime(x)

    if (direct !== null && typeof direct !== 'undefined') {
      return +direct
    }

    const refs = this.getTimeRefs(timeScale)
    const logical = timeScale.coordinateToLogical(x)

    if (!refs.length || logical === null || typeof logical === 'undefined') {
      return null
    }

    const ref = logical < refs[0].logical ? refs[0] : refs[refs.length - 1]

    return ref.time + Math.round(logical - ref.logical) * timeframe
  }

  /**
   * time -> pixel. Same as above, in the other direction.
   */
  timeToX(time: number, timeScale, timeframe: number): number | null {
    const direct = timeScale.timeToCoordinate(time as Time)

    if (direct !== null && typeof direct !== 'undefined') {
      return +direct
    }

    const refs = this.getTimeRefs(timeScale)

    if (!refs.length) {
      return null
    }

    const ref = time < refs[0].time ? refs[0] : refs[refs.length - 1]
    const offset = (time - ref.time) / timeframe

    if (typeof timeScale.logicalToCoordinate === 'function') {
      const x = timeScale.logicalToCoordinate(ref.logical + offset)

      return x === null || typeof x === 'undefined' ? null : +x
    }

    return ref.x + offset * timeScale.options().barSpacing
  }

  /**
   * Convert a plot pixel into a time / price anchor.
   * Horizontal lines only need the price, so they work on empty space too.
   */
  pixelToPoint(
    pixel: Pixel,
    fallback?: DrawingPoint,
    needTime = true
  ): DrawingPoint | null {
    const chart = this.getChart()
    const api = chart && chart.getPriceApi()
    const timeScale =
      chart && chart.chartInstance && chart.chartInstance.timeScale()

    if (!api || !timeScale) {
      return null
    }

    const timeframe = (this.$store.state[this.paneId] as ChartPaneState)
      .timeframe

    const price = api.coordinateToPrice(pixel.y) as number | null
    const time = needTime ? this.xToTime(pixel.x, timeScale, timeframe) : 0

    const resolvedPrice =
      price !== null && typeof price !== 'undefined'
        ? price
        : fallback && fallback.price
    const resolvedTime =
      time !== null && typeof time !== 'undefined'
        ? time
        : fallback && fallback.time

    if (
      typeof resolvedPrice !== 'number' ||
      typeof resolvedTime !== 'number'
    ) {
      return null
    }

    return { time: resolvedTime, price: resolvedPrice }
  }

  // ---------------------------------------------------------------------
  // creation
  // ---------------------------------------------------------------------

  onCaptureDown(event: PointerEvent) {
    if (!this.tool || event.button) {
      return
    }

    event.preventDefault()

    const chart = this.getChart()
    const start = this.eventToPixel(event)
    const point = this.pixelToPoint(start, undefined, this.tool !== 'horizontal')

    if (!chart || !point) {
      console.warn(
        '[chart/drawings] cannot convert pointer position to time / price (is the chart loaded ?)'
      )
      return
    }

    const market = chart.mainIndex

    if (this.tool === 'horizontal') {
      const drawing = createDrawing('horizontal', market, [point])
      this.commitNewDrawing(drawing)
      return
    }

    const type = this.tool
    this.draft = createDrawing(type, market, [point, { ...point }])

    const onMove = (moveEvent: PointerEvent) => {
      const next = this.pixelToPoint(
        this.eventToPixel(moveEvent),
        this.draft.points[1]
      )

      if (next) {
        this.draft.points = [this.draft.points[0], next]
      }
    }

    const onUp = (upEvent: PointerEvent) => {
      this.stopDragListeners()

      const end = this.eventToPixel(upEvent)
      const draft = this.draft
      this.draft = null

      if (draft && pixelDistance(start, end) >= MIN_DRAG_DISTANCE) {
        this.commitNewDrawing(draft)
      }
    }

    this.listenDrag(onMove, onUp)
  }

  commitNewDrawing(drawing: Drawing) {
    this.$store.commit(this.paneId + '/ADD_DRAWING', drawing)
    this.selectedId = drawing.id
    this.$emit('update:tool', null)
  }

  // ---------------------------------------------------------------------
  // selection / move / resize
  // ---------------------------------------------------------------------

  onShapeDown(event: PointerEvent, item: RenderedDrawing) {
    if (this.tool || event.button) {
      return
    }

    event.preventDefault()
    event.stopPropagation()

    this.selectedId = item.id
    this.startDrag(event, item, 'move', -1)
  }

  onHandleDown(event: PointerEvent, item: RenderedDrawing, index: number) {
    if (this.tool || event.button) {
      return
    }

    event.preventDefault()
    this.selectedId = item.id
    this.startDrag(event, item, 'point', index)
  }

  startDrag(
    event: PointerEvent,
    item: RenderedDrawing,
    mode: 'move' | 'point',
    pointIndex: number
  ) {
    const state = this.$store.state[this.paneId] as ChartPaneState
    const drawing = (state.drawings || []).find(d => d.id === item.id)

    if (!drawing) {
      return
    }

    const drag: DragState = {
      id: drawing.id,
      mode,
      pointIndex,
      start: this.eventToPixel(event, false),
      origins: item.pts.map(p => ({ ...p })),
      points: drawing.points.map(p => ({ ...p })),
      type: drawing.type
    }
    this.drag = drag

    const onMove = (moveEvent: PointerEvent) => {
      const cursor = this.eventToPixel(moveEvent, false)
      const points = drag.points.map(p => ({ ...p }))

      if (drag.mode === 'point') {
        const next = this.pixelToPoint(
          cursor,
          points[drag.pointIndex],
          drag.type !== 'horizontal'
        )

        if (next) {
          points[drag.pointIndex] = this.keepTimeIfHorizontal(
            drag.type,
            next,
            points[drag.pointIndex]
          )
        }
      } else {
        const dx = cursor.x - drag.start.x
        const dy = cursor.y - drag.start.y

        for (let i = 0; i < points.length; i++) {
          const next = this.pixelToPoint(
            { x: drag.origins[i].x + dx, y: drag.origins[i].y + dy },
            points[i],
            drag.type !== 'horizontal'
          )

          if (next) {
            points[i] = this.keepTimeIfHorizontal(drag.type, next, points[i])
          }
        }
      }

      this.override = { id: drag.id, points }
    }

    const onUp = () => {
      this.stopDragListeners()

      if (this.override && this.override.id === drag.id) {
        this.$store.commit(this.paneId + '/UPDATE_DRAWING', {
          id: drag.id,
          points: this.override.points
        })
      }

      this.override = null
      this.drag = null
    }

    this.listenDrag(onMove, onUp)
  }

  /**
   * horizontal lines only move vertically
   */
  keepTimeIfHorizontal(
    type: DrawingType,
    next: DrawingPoint,
    previous: DrawingPoint
  ): DrawingPoint {
    return type === 'horizontal'
      ? { time: previous.time, price: next.price }
      : next
  }

  listenDrag(
    onMove: (event: PointerEvent) => void,
    onUp: (event: PointerEvent) => void
  ) {
    if (this.stopDragListeners) {
      this.stopDragListeners()
    }

    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      this.stopDragListeners = null
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    this.stopDragListeners = stop
  }

  cancelInteraction() {
    if (this.stopDragListeners) {
      this.stopDragListeners()
    }

    this.draft = null
    this.override = null
    this.drag = null
  }

  // ---------------------------------------------------------------------
  // global events (deselect, keyboard)
  // ---------------------------------------------------------------------

  onWindowPointerDown(event: PointerEvent) {
    if (!this.selectedId) {
      return
    }

    const target = event.target as Element

    if (
      target &&
      target.closest &&
      target.closest('.chart-drawings__item, .chart-drawings__capture')
    ) {
      return
    }

    this.selectedId = null
  }

  onKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement

    if (
      target &&
      (/^(input|textarea|select)$/i.test(target.tagName) ||
        target.isContentEditable)
    ) {
      return
    }

    if (event.key === 'Escape') {
      if (this.draft || this.drag) {
        this.cancelInteraction()
      } else if (this.tool) {
        this.$emit('update:tool', null)
      } else {
        this.selectedId = null
      }
    } else if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      this.selectedId
    ) {
      event.preventDefault()
      this.$store.commit(this.paneId + '/REMOVE_DRAWING', this.selectedId)
      this.selectedId = null
    }
  }
}
</script>

<style lang="scss" scoped>
.chart-drawings {
  position: absolute;
  z-index: 2;
  overflow: hidden;
  pointer-events: none;

  &__hint {
    position: absolute;
    top: 44px;
    left: 50%;
    transform: translateX(-50%);
    padding: 4px 12px;
    border-radius: 4px;
    background: rgba(0, 0, 0, 0.75);
    color: #fff;
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
    z-index: 2;
  }

  &__svg {
    position: absolute;
    overflow: hidden;
    pointer-events: none;
    touch-action: none;
  }

  &__shape {
    stroke: currentColor;
    fill: none;
    stroke-linecap: round;
    pointer-events: none;
  }

  &__hit {
    stroke: transparent;
    stroke-width: 14px;
    fill: none;
    pointer-events: stroke;
    cursor: pointer;
    touch-action: none;
  }

  &__rect {
    stroke: currentColor;
    fill: currentColor;
    fill-opacity: 0.12;
    pointer-events: all;
    cursor: pointer;
    touch-action: none;
  }

  &__handle {
    fill: var(--theme-background-base, #111);
    stroke: currentColor;
    stroke-width: 2px;
    pointer-events: all;
    cursor: move;
    touch-action: none;
  }

  &__capture {
    fill: transparent;
    pointer-events: none;
  }

  &__svg.-drawing {
    cursor: crosshair;

    .chart-drawings__capture {
      pointer-events: all;
      cursor: crosshair;
      touch-action: none;
    }

    .chart-drawings__hit,
    .chart-drawings__rect,
    .chart-drawings__handle {
      pointer-events: none;
    }
  }
}
</style>
