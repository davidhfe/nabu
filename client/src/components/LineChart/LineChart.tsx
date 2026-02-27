import { useRef, useEffect, useState, useCallback } from 'react'
import type { LineResult } from '../../api/types'

interface Props {
  data: LineResult
  label?: string
  color?: string
}

export function LineChart({ data, label, color = '#60a5fa' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 600, height: 200 })
  const [hover, setHover] = useState<{ idx: number; x: number; y: number } | null>(null)

  // Observe container size
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const obs = new ResizeObserver(entries => {
      const { width } = entries[0].contentRect
      if (width > 0) setSize({ width, height: 200 })
    })
    obs.observe(container)
    return () => obs.disconnect()
  }, [])

  const padding = { top: 20, right: 20, bottom: 30, left: 60 }
  const plotW = size.width - padding.left - padding.right
  const plotH = size.height - padding.top - padding.bottom

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    canvas.width = size.width * dpr
    canvas.height = size.height * dpr
    ctx.scale(dpr, dpr)

    ctx.clearRect(0, 0, size.width, size.height)

    const { values, min, max } = data
    const n = values.length
    if (n === 0) return

    const range = max - min || 1

    // Background
    ctx.fillStyle = '#111827'
    ctx.fillRect(0, 0, size.width, size.height)

    // Grid lines
    ctx.strokeStyle = '#1f2937'
    ctx.lineWidth = 1
    const numGridY = 4
    for (let i = 0; i <= numGridY; i++) {
      const y = padding.top + (plotH * i) / numGridY
      ctx.beginPath()
      ctx.moveTo(padding.left, y)
      ctx.lineTo(padding.left + plotW, y)
      ctx.stroke()
    }

    // Y axis labels
    ctx.fillStyle = '#6b7280'
    ctx.font = '10px monospace'
    ctx.textAlign = 'right'
    for (let i = 0; i <= numGridY; i++) {
      const y = padding.top + (plotH * i) / numGridY
      const val = max - (range * i) / numGridY
      ctx.fillText(val.toPrecision(4), padding.left - 6, y + 3)
    }

    // X axis labels
    ctx.textAlign = 'center'
    const coords = data.coords
    const numLabelsX = Math.min(6, n)
    for (let i = 0; i < numLabelsX; i++) {
      const idx = Math.round((i * (n - 1)) / (numLabelsX - 1))
      const x = padding.left + (idx / (n - 1)) * plotW
      const labelVal = coords ? coords[idx] : idx
      ctx.fillText(
        typeof labelVal === 'number' ? labelVal.toPrecision(4) : String(idx),
        x,
        size.height - 6
      )
    }

    // Line
    ctx.strokeStyle = color
    ctx.lineWidth = 1.5
    ctx.beginPath()
    for (let i = 0; i < n; i++) {
      const x = padding.left + (i / (n - 1)) * plotW
      const v = values[i]
      if (v === null || isNaN(v)) continue
      const y = padding.top + plotH - ((v - min) / range) * plotH
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()

    // Hover indicator
    if (hover) {
      const x = padding.left + (hover.idx / (n - 1)) * plotW
      const v = values[hover.idx]
      if (v != null && !isNaN(v)) {
        const y = padding.top + plotH - ((v - min) / range) * plotH
        ctx.strokeStyle = '#ffffff40'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(x, padding.top)
        ctx.lineTo(x, padding.top + plotH)
        ctx.stroke()

        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(x, y, 3, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // Axis label
    if (label || data.axis) {
      ctx.fillStyle = '#9ca3af'
      ctx.font = '11px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(label || data.axis, padding.left + plotW / 2, size.height - 16)
    }
  }, [data, size, color, hover, label, plotW, plotH])

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left - padding.left
    if (x < 0 || x > plotW) { setHover(null); return }
    const idx = Math.round((x / plotW) * (data.values.length - 1))
    setHover({ idx, x: e.clientX - rect.left, y: e.clientY - rect.top })
  }, [data, plotW, padding.left])

  return (
    <div ref={containerRef} className="relative w-full">
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height }}
        className="rounded"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHover(null)}
      />
      {hover && data.values[hover.idx] != null && !isNaN(data.values[hover.idx]!) && (
        <div
          className="absolute bg-gray-900/90 text-xs px-2 py-1 rounded border border-gray-700 font-mono pointer-events-none"
          style={{ left: hover.x + 10, top: hover.y - 30 }}
        >
          {data.coords ? `${data.axis}=${data.coords[hover.idx]?.toFixed(2)}` : `[${hover.idx}]`}
          {' '}
          <span className="text-blue-400">{data.values[hover.idx]!.toFixed(4)}</span>
        </div>
      )}
    </div>
  )
}
