import { useRef, useEffect, useState } from 'react'
import type { HistogramData } from '../../api/types'

interface Props {
  data: HistogramData
  color?: string
}

export function Histogram({ data, color = '#60a5fa' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(300)
  const height = 120

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const obs = new ResizeObserver(entries => {
      const w = entries[0].contentRect.width
      if (w > 0) setWidth(w)
    })
    obs.observe(container)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    canvas.width = width * dpr
    canvas.height = height * dpr
    ctx.scale(dpr, dpr)

    ctx.clearRect(0, 0, width, height)

    const { bins } = data
    if (bins.length === 0) return

    const padding = { top: 8, right: 8, bottom: 20, left: 8 }
    const plotW = width - padding.left - padding.right
    const plotH = height - padding.top - padding.bottom

    const maxCount = Math.max(...bins.map(b => b.count))
    if (maxCount === 0) return
    const barW = plotW / bins.length

    // Bars
    for (let i = 0; i < bins.length; i++) {
      const barH = (bins[i].count / maxCount) * plotH
      const x = padding.left + i * barW
      const y = padding.top + plotH - barH
      ctx.fillStyle = color + '80'
      ctx.fillRect(x, y, Math.max(barW - 1, 1), barH)
    }

    // X axis labels
    ctx.fillStyle = '#6b7280'
    ctx.font = '9px monospace'
    ctx.textAlign = 'center'
    const first = bins[0].min
    const last = bins[bins.length - 1].max
    ctx.fillText(first.toPrecision(3), padding.left, height - 4)
    ctx.fillText(last.toPrecision(3), padding.left + plotW, height - 4)
    const mid = (first + last) / 2
    ctx.fillText(mid.toPrecision(3), padding.left + plotW / 2, height - 4)
  }, [data, width, color])

  return (
    <div ref={containerRef} className="w-full">
      <canvas
        ref={canvasRef}
        style={{ width, height }}
        className="rounded"
      />
    </div>
  )
}
