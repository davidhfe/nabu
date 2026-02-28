import { useRef, useEffect, useState, useCallback, useMemo } from 'react'
import type { SliceResult } from '../../api/types'
import { buildLUT, sampleRamp, type ColorRamp } from '../ColorRamp/colorRamps'

export interface ScaleConfig {
  autoRange: boolean
  manualMin: number
  manualMax: number
  logScale: boolean
}

interface Props {
  slice: SliceResult
  ramp: ColorRamp
  scale: ScaleConfig
  onHover?: (x: number, y: number, value: number | null) => void
  onClick?: (row: number, col: number) => void
  children?: React.ReactNode
}

export function Heatmap({ slice, ramp, scale, onHover, onClick, children }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [hoverInfo, setHoverInfo] = useState<{
    x: number; y: number; value: number | null;
    coordX?: number; coordY?: number
  } | null>(null)

  const lut = useMemo(() => buildLUT(ramp), [ramp])

  const effectiveMin = scale.autoRange ? slice.min : scale.manualMin
  const effectiveMax = scale.autoRange ? slice.max : scale.manualMax

  // Render heatmap to canvas
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const { width, height, data } = slice
    canvas.width = width
    canvas.height = height

    const imageData = ctx.createImageData(width, height)
    const range = effectiveMax - effectiveMin || 1
    const useLog = scale.logScale && effectiveMin > 0

    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const val = data[row * width + col]
        const idx = (row * width + col) * 4

        if (val === null || val === undefined || isNaN(val)) {
          imageData.data[idx] = 0
          imageData.data[idx + 1] = 0
          imageData.data[idx + 2] = 0
          imageData.data[idx + 3] = 40
        } else {
          let t: number
          if (useLog) {
            const logMin = Math.log(effectiveMin)
            const logMax = Math.log(effectiveMax)
            const logVal = Math.log(Math.max(val, effectiveMin))
            t = (logVal - logMin) / (logMax - logMin || 1)
          } else {
            t = (val - effectiveMin) / range
          }
          t = Math.max(0, Math.min(1, t))
          const li = Math.round(t * 255)
          imageData.data[idx] = lut[li * 3]
          imageData.data[idx + 1] = lut[li * 3 + 1]
          imageData.data[idx + 2] = lut[li * 3 + 2]
          imageData.data[idx + 3] = 255
        }
      }
    }

    ctx.putImageData(imageData, 0, 0)
  }, [slice, lut, effectiveMin, effectiveMax, scale.logScale])

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return

    const rect = canvas.getBoundingClientRect()
    const scaleX = slice.width / rect.width
    const scaleY = slice.height / rect.height
    const col = Math.floor((e.clientX - rect.left) * scaleX)
    const row = Math.floor((e.clientY - rect.top) * scaleY)

    if (col >= 0 && col < slice.width && row >= 0 && row < slice.height) {
      const value = slice.data[row * slice.width + col]
      const coordX = slice.coordX?.[col]
      const coordY = slice.coordY?.[row]
      setHoverInfo({ x: col, y: row, value, coordX, coordY })
      onHover?.(col, row, value)
    }
  }, [slice, onHover])

  const handleClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas || !onClick) return
    const rect = canvas.getBoundingClientRect()
    const scaleX = slice.width / rect.width
    const scaleY = slice.height / rect.height
    const col = Math.floor((e.clientX - rect.left) * scaleX)
    const row = Math.floor((e.clientY - rect.top) * scaleY)
    if (col >= 0 && col < slice.width && row >= 0 && row < slice.height) {
      onClick(row, col)
    }
  }, [slice, onClick])

  // Color bar stops for CSS gradient
  const gradientStops = useMemo(() => {
    return [0, 0.25, 0.5, 0.75, 1].map(t => {
      const [r, g, b] = sampleRamp(ramp, t)
      return `rgb(${r},${g},${b})`
    }).join(', ')
  }, [ramp])

  return (
    <div ref={containerRef}>
      {/* Canvas area — aspect-ratio preserving, height-capped */}
      <div
        className="relative max-w-full"
        style={{ aspectRatio: `${slice.width} / ${slice.height}`, maxHeight: '60vh' }}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full cursor-crosshair"
          style={{ imageRendering: 'pixelated' }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
          onClick={handleClick}
        />

        {/* Overlays (MapOverlay, blend canvas) rendered via children */}
        {children}

        {/* Hover tooltip */}
        {hoverInfo && (
          <div className="absolute top-2 right-2 bg-gray-900/90 text-xs px-3 py-2 rounded border border-gray-700 font-mono z-20">
            <div>Value: <span className="text-blue-400">{hoverInfo.value != null ? hoverInfo.value.toFixed(4) : 'No data'}</span></div>
            {hoverInfo.coordY !== undefined && (
              <div>{slice.dimY}: <span className="text-gray-300">{hoverInfo.coordY.toFixed(2)}</span></div>
            )}
            {hoverInfo.coordX !== undefined && (
              <div>{slice.dimX}: <span className="text-gray-300">{hoverInfo.coordX.toFixed(2)}</span></div>
            )}
            <div className="text-gray-600">[{hoverInfo.y}, {hoverInfo.x}]</div>
          </div>
        )}
      </div>

      {/* Color bar */}
      <div className="flex items-center gap-2 mt-2">
        <span className="text-xs text-gray-500 font-mono">{effectiveMin.toFixed(2)}</span>
        <div className="flex-1 h-3 rounded" style={{
          background: `linear-gradient(to right, ${gradientStops})`
        }} />
        <span className="text-xs text-gray-500 font-mono">{effectiveMax.toFixed(2)}</span>
      </div>
    </div>
  )
}
