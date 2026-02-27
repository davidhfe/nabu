import { useRef, useEffect } from 'react'
import { COASTLINES } from './coastlines'

interface Props {
  width: number
  height: number
  // The coordinate ranges of the data
  lonMin: number
  lonMax: number
  latMin: number
  latMax: number
}

/**
 * Renders coastline outlines on a canvas that overlays the heatmap.
 * Uses equirectangular projection (lon maps linearly to x, lat to y).
 */
export function MapOverlay({ width, height, lonMin, lonMax, latMin, latMax }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    canvas.width = width
    canvas.height = height
    ctx.clearRect(0, 0, width, height)

    const lonRange = lonMax - lonMin || 1
    const latRange = latMax - latMin || 1

    function lonToX(lon: number): number {
      return ((lon - lonMin) / lonRange) * width
    }

    function latToY(lat: number): number {
      // Latitude increases upward, but canvas Y increases downward
      return ((latMax - lat) / latRange) * height
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)'
    ctx.lineWidth = 1
    ctx.lineJoin = 'round'

    for (const polyline of COASTLINES) {
      ctx.beginPath()
      let started = false
      for (const [lon, lat] of polyline) {
        const x = lonToX(lon)
        const y = latToY(lat)
        // Only draw segments that are within or near the viewport
        if (x >= -width && x <= 2 * width && y >= -height && y <= 2 * height) {
          if (!started) {
            ctx.moveTo(x, y)
            started = true
          } else {
            ctx.lineTo(x, y)
          }
        } else {
          // If we jump far out of bounds, break the path to avoid long lines
          started = false
        }
      }
      ctx.stroke()
    }

    // Draw lat/lon grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
    ctx.lineWidth = 0.5

    // Latitude grid
    for (let lat = -90; lat <= 90; lat += 30) {
      if (lat >= latMin && lat <= latMax) {
        const y = latToY(lat)
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }
    }

    // Longitude grid
    for (let lon = -180; lon <= 180; lon += 30) {
      if (lon >= lonMin && lon <= lonMax) {
        const x = lonToX(lon)
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, height)
        ctx.stroke()
      }
    }
  }, [width, height, lonMin, lonMax, latMin, latMax])

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{ imageRendering: 'auto' }}
    />
  )
}
