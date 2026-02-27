import { useState, useCallback, useMemo, useRef, useEffect } from 'react'
import { uploadFile, getMetadata, getSlice, getStats, getHistogram, getLine } from './api/client'
import type { FileInfo, MetadataResponse, VarInfo, SliceResult, Stats, HistogramData, LineResult } from './api/types'
import { Heatmap, type ScaleConfig } from './components/Heatmap/Heatmap'
import { LineChart } from './components/LineChart/LineChart'
import { Histogram } from './components/Histogram/Histogram'
import { RAMPS, getRampByName, sampleRamp, buildLUT, type ColorRamp } from './components/ColorRamp/colorRamps'
import { MapOverlay } from './components/MapOverlay/MapOverlay'
import { DimensionSlider } from './components/DimensionSlider/DimensionSlider'

// Lightweight canvas that renders a slice to ImageData — no tooltip, no interactions.
// Used as a blend overlay during animated playback crossfades.
function HeatmapCanvas({ slice, ramp, scale }: {
  slice: SliceResult
  ramp: ColorRamp
  scale: ScaleConfig
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const lut = useMemo(() => buildLUT(ramp), [ramp])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const { width, height, data } = slice
    canvas.width = width
    canvas.height = height
    const eMin = scale.autoRange ? slice.min : scale.manualMin
    const eMax = scale.autoRange ? slice.max : scale.manualMax
    const range = eMax - eMin || 1
    const useLog = scale.logScale && eMin > 0
    const imageData = ctx.createImageData(width, height)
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
            const logMin = Math.log(eMin)
            const logMax = Math.log(eMax)
            t = (Math.log(Math.max(val, eMin)) - logMin) / (logMax - logMin || 1)
          } else {
            t = (val - eMin) / range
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
  }, [slice, lut, scale.autoRange, scale.manualMin, scale.manualMax, scale.logScale])

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-auto pointer-events-none"
      style={{ imageRendering: 'pixelated' as const }}
    />
  )
}

function App() {
  const [files, setFiles] = useState<FileInfo[]>([])
  const [selectedFile, setSelectedFile] = useState<FileInfo | null>(null)
  const [metadata, setMetadata] = useState<MetadataResponse | null>(null)
  const [selectedVar, setSelectedVar] = useState<VarInfo | null>(null)
  const [sliceData, setSliceData] = useState<SliceResult | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [histogram, setHistogram] = useState<HistogramData | null>(null)
  const [dimIndices, setDimIndices] = useState<Record<string, number>>({})
  const [uploading, setUploading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  // Color ramp & scale
  const [rampName, setRampName] = useState('Viridis')
  const [scaleConfig, setScaleConfig] = useState<ScaleConfig>({
    autoRange: true,
    manualMin: 0,
    manualMax: 1,
    logScale: false,
  })

  // Variable search
  const [varSearch, setVarSearch] = useState('')

  // 1D line chart state
  const [lineData, setLineData] = useState<LineResult | null>(null)
  const [lineAxis, setLineAxis] = useState<string | null>(null)

  // Show/hide panels
  const [showHistogram, setShowHistogram] = useState(true)
  const [showLine, setShowLine] = useState(false)

  // Playback
  const [playingDim, setPlayingDim] = useState<string | null>(null)
  const [playSpeed, setPlaySpeed] = useState(4)
  const dimIndicesRef = useRef(dimIndices)
  useEffect(() => { dimIndicesRef.current = dimIndices }, [dimIndices])

  // Crossfade blend overlay for smooth playback transitions
  const [blendSlice, setBlendSlice] = useState<SliceResult | null>(null)
  const blendRef = useRef<HTMLDivElement>(null)

  // Request counter to discard stale slice responses
  const sliceRequestId = useRef(0)
  // Debounced loading overlay — only shows after a delay to prevent flicker
  const [showLoadingOverlay, setShowLoadingOverlay] = useState(false)
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout>>()

  const ramp = useMemo(() => getRampByName(rampName), [rampName])

  const loadFile = useCallback(async (info: FileInfo) => {
    setSelectedFile(info)
    setSelectedVar(null)
    setSliceData(null)
    setStats(null)
    setHistogram(null)
    setLineData(null)
    const meta = await getMetadata(info.id)
    setMetadata(meta)
  }, [])

  const handleUpload = useCallback(async (file: File) => {
    setUploading(true)
    try {
      const info = await uploadFile(file)
      setFiles(prev => [...prev, info])
      await loadFile(info)
    } catch (err) {
      console.error('Upload failed:', err)
    } finally {
      setUploading(false)
    }
  }, [loadFile])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files[0]
    if (file) handleUpload(file)
  }, [handleUpload])

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleUpload(file)
  }, [handleUpload])

  const selectVariable = useCallback(async (varInfo: VarInfo) => {
    if (!selectedFile) return
    setSelectedVar(varInfo)
    setLoading(true)
    setShowLoadingOverlay(false)
    setLineData(null)
    setShowLine(false)

    // Reset request counter so any in-flight slice requests are discarded
    ++sliceRequestId.current

    const indices: Record<string, number> = {}
    for (let i = 0; i < varInfo.dimensions.length - 2; i++) {
      indices[varInfo.dimensions[i]] = 0
    }
    setDimIndices(indices)

    try {
      const [slice, varStats, hist] = await Promise.all([
        getSlice(selectedFile.id, varInfo.name, indices),
        getStats(selectedFile.id, varInfo.name),
        getHistogram(selectedFile.id, varInfo.name),
      ])
      setSliceData(slice)
      setStats(varStats)
      setHistogram(hist)
      setScaleConfig(prev => ({
        ...prev,
        manualMin: varStats.min,
        manualMax: varStats.max,
      }))
    } catch (err) {
      console.error('Failed to load variable:', err)
    } finally {
      setLoading(false)
    }
  }, [selectedFile])

  const updateDimIndex = useCallback(async (dimName: string, index: number) => {
    if (!selectedFile || !selectedVar) return
    // Use ref to always get latest dimIndices, avoiding stale closure
    const newIndices = { ...dimIndicesRef.current, [dimName]: index }
    setDimIndices(newIndices)

    // Increment request counter — only the latest request's response will be applied
    const myRequestId = ++sliceRequestId.current

    // Debounced loading: show overlay only if request takes > 150ms
    clearTimeout(loadingTimerRef.current)
    loadingTimerRef.current = setTimeout(() => {
      if (sliceRequestId.current === myRequestId) {
        setShowLoadingOverlay(true)
      }
    }, 150)

    try {
      const slice = await getSlice(selectedFile.id, selectedVar.name, newIndices)
      // Only apply if this is still the most recent request
      if (sliceRequestId.current === myRequestId) {
        setSliceData(slice)
      }
    } catch (err) {
      console.error('Failed to load slice:', err)
    } finally {
      if (sliceRequestId.current === myRequestId) {
        clearTimeout(loadingTimerRef.current)
        setShowLoadingOverlay(false)
      }
    }
  }, [selectedFile, selectedVar])

  // Handle heatmap click for 1D cross-sections
  const handleHeatmapClick = useCallback(async (row: number, col: number) => {
    if (!selectedFile || !selectedVar || !sliceData) return

    // Build indices fixing all dims, then unfix one for the cross-section
    const allIndices: Record<string, number> = { ...dimIndices }
    allIndices[sliceData.dimY] = row
    allIndices[sliceData.dimX] = col

    // Get cross-section along X (fix Y at clicked row)
    const xIndices = { ...allIndices }
    delete xIndices[sliceData.dimX]

    try {
      setShowLine(true)
      const line = await getLine(selectedFile.id, selectedVar.name, xIndices)
      setLineData(line)
      setLineAxis(sliceData.dimX)
    } catch (err) {
      console.error('Failed to load line:', err)
    }
  }, [selectedFile, selectedVar, sliceData, dimIndices])

  // Stop playback when variable changes
  useEffect(() => { setPlayingDim(null) }, [selectedVar?.name])

  // Animated playback engine with GPU-composited crossfade
  // Pre-fetches the next frame, renders it to a blend overlay canvas,
  // then animates CSS opacity from 0→1 via rAF + direct DOM manipulation.
  // Per-frame cost during animation is a single CSS property change (no React re-renders).
  useEffect(() => {
    if (!playingDim || !selectedFile || !selectedVar || !metadata) return
    const dimInfo = metadata.metadata.dimensions.find(d => d.name === playingDim)
    if (!dimInfo) return
    const maxIdx = dimInfo.length - 1
    if (maxIdx <= 0) return

    let cancelled = false
    let animFrameId: number | null = null
    let currentIdx = dimIndicesRef.current[playingDim] ?? 0
    let prefetchPromise: Promise<SliceResult | null> | null = null

    // Invalidate any in-flight manual slice requests
    ++sliceRequestId.current

    const wrapIdx = (i: number) => (i > maxIdx ? 0 : i)

    const fetchFrame = (idx: number): Promise<SliceResult | null> => {
      const newIndices = { ...dimIndicesRef.current, [playingDim]: idx }
      return getSlice(selectedFile.id, selectedVar.name, newIndices).catch(() => null)
    }

    const runCycle = async () => {
      if (cancelled) return

      const nextIdx = wrapIdx(currentIdx + 1)

      // Get next frame from prefetch pipeline or fresh fetch
      let nextFrame: SliceResult | null = null
      if (prefetchPromise) {
        nextFrame = await prefetchPromise
        prefetchPromise = null
      } else {
        nextFrame = await fetchFrame(nextIdx)
      }

      if (cancelled || !nextFrame) {
        // Can't blend — just display and advance
        if (nextFrame) {
          currentIdx = nextIdx
          setDimIndices(prev => ({ ...prev, [playingDim]: currentIdx }))
          setSliceData(nextFrame)
        }
        if (!cancelled) setTimeout(() => runCycle().catch(() => {}), 100)
        return
      }

      // Set blend slice → renders overlay canvas at opacity 0
      setBlendSlice(nextFrame)

      // Kick off prefetch for the frame after next (pipeline hides latency)
      prefetchPromise = fetchFrame(wrapIdx(nextIdx + 1))

      // Wait one frame for React to commit the blend canvas to DOM
      await new Promise(r => requestAnimationFrame(r))
      if (cancelled) return

      // Animate opacity from 0→1 via direct DOM manipulation (no React re-renders)
      const duration = 1000 / playSpeed
      const startTime = performance.now()

      await new Promise<void>((resolve) => {
        const animate = (now: number) => {
          if (cancelled) { resolve(); return }
          const t = Math.min((now - startTime) / duration, 1)
          if (blendRef.current) {
            blendRef.current.style.opacity = String(t)
          }
          if (t < 1) {
            animFrameId = requestAnimationFrame(animate)
          } else {
            resolve()
          }
        }
        animFrameId = requestAnimationFrame(animate)
      })

      if (cancelled) return

      // Transition complete — swap: promote blend to main, clear overlay
      currentIdx = nextIdx
      setDimIndices(prev => ({ ...prev, [playingDim]: currentIdx }))
      setSliceData(nextFrame)
      setBlendSlice(null)

      // Continue pipeline
      runCycle().catch(() => {})
    }

    runCycle().catch(err => {
      if (!cancelled) console.error('Playback error:', err)
    })

    return () => {
      cancelled = true
      if (animFrameId != null) cancelAnimationFrame(animFrameId)
      setBlendSlice(null)
    }
  }, [playingDim, playSpeed, selectedFile, selectedVar, metadata])

  // PNG export
  const exportPNG = useCallback(() => {
    const canvas = document.querySelector('canvas')
    if (!canvas) return
    const link = document.createElement('a')
    link.download = `nabu-${selectedVar?.name ?? 'slice'}.png`
    link.href = canvas.toDataURL('image/png')
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }, [selectedVar?.name])

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (!selectedVar || !metadata) return

      const scrubDims = selectedVar.dimensions.slice(0, -2)
      if (scrubDims.length === 0) return
      const activeDim = playingDim ?? scrubDims[0]
      const dimInfo = metadata.metadata.dimensions.find(d => d.name === activeDim)
      if (!dimInfo) return
      const maxIdx = dimInfo.length - 1

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault()
          if (playingDim) setPlayingDim(null)
          updateDimIndex(activeDim, Math.max(0, (dimIndices[activeDim] ?? 0) - 1))
          break
        case 'ArrowRight':
          e.preventDefault()
          if (playingDim) setPlayingDim(null)
          updateDimIndex(activeDim, Math.min(maxIdx, (dimIndices[activeDim] ?? 0) + 1))
          break
        case ' ':
          e.preventDefault()
          setPlayingDim(prev => prev === scrubDims[0] ? null : scrubDims[0])
          break
        case 's':
          if (!e.ctrlKey && !e.metaKey) {
            e.preventDefault()
            exportPNG()
          }
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedVar, metadata, dimIndices, playingDim, updateDimIndex, exportPNG])

  const variables = metadata?.metadata.variables ?? []
  const dataVars = variables.filter(v => v.dimensions.length >= 2)
  const coordVars = variables.filter(v => v.dimensions.length < 2)
  const globalAttrs = metadata?.metadata.attributes ?? []

  // Filtered variables
  const filteredDataVars = useMemo(() => {
    if (!varSearch) return dataVars
    const q = varSearch.toLowerCase()
    return dataVars.filter(v => {
      const longName = v.attributes?.find(a => a.name === 'long_name')?.value
      return v.name.toLowerCase().includes(q) ||
        (typeof longName === 'string' && longName.toLowerCase().includes(q))
    })
  }, [dataVars, varSearch])

  // Detect geographic data (lat/lon coordinate axes)
  const geoInfo = useMemo(() => {
    if (!sliceData) return null
    const dims = [sliceData.dimX.toLowerCase(), sliceData.dimY.toLowerCase()]
    const latLike = dims.some(d => d === 'lat' || d === 'latitude')
    const lonLike = dims.some(d => d === 'lon' || d === 'longitude')
    if (!latLike || !lonLike || !sliceData.coordX || !sliceData.coordY) return null

    // Figure out which axis is lon and which is lat
    const xIsLon = sliceData.dimX.toLowerCase().startsWith('lon')
    const lons = xIsLon ? sliceData.coordX : sliceData.coordY
    const lats = xIsLon ? sliceData.coordY : sliceData.coordX

    return {
      lonMin: Math.min(lons[0], lons[lons.length - 1]),
      lonMax: Math.max(lons[0], lons[lons.length - 1]),
      latMin: Math.min(lats[0], lats[lats.length - 1]),
      latMax: Math.max(lats[0], lats[lats.length - 1]),
    }
  }, [sliceData])

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100">
      {/* Header */}
      <header className="border-b border-gray-800 px-6 py-3 flex items-center gap-4">
        <h1 className="text-lg font-semibold tracking-tight">Nabu</h1>
        {selectedFile && (
          <span className="text-sm text-gray-500">{metadata?.fileName}</span>
        )}
        <div className="ml-auto flex items-center gap-3">
          {sliceData && (
            <button
              className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-200 border border-gray-700 hover:border-gray-500 rounded px-2.5 py-1.5 transition-colors"
              onClick={exportPNG}
              title="Export as PNG (S)"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 1v7M3 5l3 3 3-3M1 9v1.5a.5.5 0 00.5.5h9a.5.5 0 00.5-.5V9" />
              </svg>
              PNG
            </button>
          )}
          {selectedVar && selectedVar.dimensions.length > 2 && (
            <span className="text-xs text-gray-600 font-mono hidden sm:block">
              ← → step &nbsp; Space play &nbsp; S save
            </span>
          )}
        </div>
      </header>

      <div className="flex h-[calc(100vh-53px)]">
        {/* Sidebar */}
        <aside className="w-72 border-r border-gray-800 p-4 flex flex-col gap-4 overflow-y-auto flex-shrink-0">
          {/* Upload zone */}
          <div
            className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
              dragOver ? 'border-blue-500 bg-blue-500/10' : 'border-gray-700 hover:border-gray-500'
            }`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => document.getElementById('file-input')?.click()}
          >
            <input
              id="file-input"
              type="file"
              accept=".nc,.nc4,.netcdf"
              className="hidden"
              onChange={handleFileInput}
            />
            {uploading ? (
              <p className="text-gray-400">Uploading...</p>
            ) : (
              <>
                <p className="text-gray-400 text-sm">Drop .nc file here</p>
                <p className="text-gray-600 text-xs mt-1">or click to browse</p>
              </>
            )}
          </div>

          {/* File list */}
          {files.length > 0 && (
            <div className="flex flex-col gap-1">
              <h2 className="text-xs font-medium text-gray-500 uppercase tracking-wider">Files</h2>
              {files.map(f => (
                <button
                  key={f.id}
                  className={`text-left px-3 py-2 rounded text-sm transition-colors ${
                    selectedFile?.id === f.id
                      ? 'bg-gray-800 text-white'
                      : 'text-gray-400 hover:bg-gray-800/50'
                  }`}
                  onClick={() => loadFile(f)}
                >
                  <div className="truncate">{f.name}</div>
                  <div className="text-xs text-gray-600">{(f.size / 1024 / 1024).toFixed(1)} MB</div>
                </button>
              ))}
            </div>
          )}

          {/* Variable search + list */}
          {metadata && dataVars.length > 0 && (
            <div className="flex flex-col gap-1">
              <h2 className="text-xs font-medium text-gray-500 uppercase tracking-wider">Variables</h2>
              {dataVars.length > 5 && (
                <input
                  type="text"
                  placeholder="Search variables..."
                  value={varSearch}
                  onChange={(e) => setVarSearch(e.target.value)}
                  className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-gray-300 placeholder-gray-600 focus:outline-none focus:border-gray-500"
                />
              )}
              {filteredDataVars.map(v => (
                <button
                  key={v.name}
                  className={`text-left px-3 py-2 rounded text-sm transition-colors ${
                    selectedVar?.name === v.name
                      ? 'bg-blue-900/50 text-blue-300 border border-blue-800'
                      : 'text-gray-400 hover:bg-gray-800/50'
                  }`}
                  onClick={() => selectVariable(v)}
                >
                  <div className="font-medium">{v.name}</div>
                  <div className="text-xs text-gray-600">
                    {v.dimensions.join(' x ')} [{v.shape.join(', ')}]
                  </div>
                  {v.attributes?.find(a => a.name === 'units') && (
                    <div className="text-xs text-gray-600">
                      {String(v.attributes?.find(a => a.name === 'units')?.value)}
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Coordinate variables */}
          {metadata && coordVars.length > 0 && (
            <div className="flex flex-col gap-1">
              <h2 className="text-xs font-medium text-gray-500 uppercase tracking-wider">Coordinates</h2>
              {coordVars.map(v => (
                <div key={v.name} className="px-3 py-1 text-xs text-gray-500">
                  {v.name} ({v.shape[0]})
                  {v.attributes?.find(a => a.name === 'units') && (
                    <span className="text-gray-600"> {String(v.attributes?.find(a => a.name === 'units')?.value)}</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Global Attributes */}
          {globalAttrs.length > 0 && (
            <div className="flex flex-col gap-1">
              <h2 className="text-xs font-medium text-gray-500 uppercase tracking-wider">Attributes</h2>
              {globalAttrs.map(a => (
                <div key={a.name} className="px-3 py-1 text-xs">
                  <span className="text-gray-500">{a.name}:</span>{' '}
                  <span className="text-gray-400">{String(a.value)}</span>
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Main content area */}
        <main className="flex-1 p-6 overflow-y-auto">
          {!selectedFile ? (
            <div className="flex items-center justify-center h-full text-gray-600">
              <p>Upload a NetCDF file to get started</p>
            </div>
          ) : !selectedVar ? (
            <div className="flex items-center justify-center h-full text-gray-600">
              <p>Select a variable from the sidebar</p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {/* Variable title + stats */}
              <div className="flex items-baseline gap-4 flex-wrap">
                <h2 className="text-lg font-medium">{selectedVar.name}</h2>
                {selectedVar.attributes?.find(a => a.name === 'long_name') && (
                  <span className="text-sm text-gray-500">
                    {String(selectedVar.attributes?.find(a => a.name === 'long_name')?.value)}
                  </span>
                )}
                {stats && (
                  <span className="text-xs text-gray-600 font-mono ml-auto">
                    min={stats.min.toFixed(2)} max={stats.max.toFixed(2)} mean={stats.mean.toFixed(2)} std={stats.stddev.toFixed(2)}
                  </span>
                )}
              </div>

              {/* Controls: dimension sliders + color/scale */}
              <div className="flex flex-col gap-3">
                {/* Dimension sliders with playback controls */}
                {selectedVar.dimensions.length > 2 && (
                  <div className="flex flex-col gap-2">
                    {selectedVar.dimensions.slice(0, -2).map((dimName) => {
                      const dimInfo = metadata?.metadata.dimensions.find(d => d.name === dimName)
                      const maxIdx = (dimInfo?.length ?? 1) - 1
                      const currentIdx = dimIndices[dimName] ?? 0
                      return (
                        <DimensionSlider
                          key={dimName}
                          dimName={dimName}
                          maxIndex={maxIdx}
                          currentIndex={currentIdx}
                          playing={playingDim === dimName}
                          speed={playSpeed}
                          onIndexChange={(idx) => {
                            if (playingDim === dimName) setPlayingDim(null)
                            updateDimIndex(dimName, idx)
                          }}
                          onTogglePlay={() => setPlayingDim(prev => prev === dimName ? null : dimName)}
                          onSpeedChange={setPlaySpeed}
                        />
                      )
                    })}
                  </div>
                )}

                {/* Color ramp + scale controls */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-gray-500">Color</label>
                    <select
                      value={rampName}
                      onChange={(e) => setRampName(e.target.value)}
                      className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-gray-300 focus:outline-none focus:border-gray-500"
                    >
                      {RAMPS.map(r => (
                        <option key={r.name} value={r.name}>{r.name}</option>
                      ))}
                    </select>
                    <div className="w-16 h-4 rounded" style={{
                      background: `linear-gradient(to right, ${
                        [0, 0.25, 0.5, 0.75, 1].map(t => {
                          const [r, g, b] = sampleRamp(ramp, t)
                          return `rgb(${r},${g},${b})`
                        }).join(', ')
                      })`
                    }} />
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-xs text-gray-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={scaleConfig.autoRange}
                        onChange={(e) => setScaleConfig(prev => ({ ...prev, autoRange: e.target.checked }))}
                        className="accent-blue-500"
                      />
                      Auto range
                    </label>
                    {!scaleConfig.autoRange && (
                      <>
                        <input
                          type="number"
                          value={scaleConfig.manualMin}
                          step="any"
                          onChange={(e) => setScaleConfig(prev => ({ ...prev, manualMin: parseFloat(e.target.value) || 0 }))}
                          className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-gray-300 w-20 font-mono focus:outline-none focus:border-gray-500"
                        />
                        <span className="text-gray-600 text-xs">to</span>
                        <input
                          type="number"
                          value={scaleConfig.manualMax}
                          step="any"
                          onChange={(e) => setScaleConfig(prev => ({ ...prev, manualMax: parseFloat(e.target.value) || 1 }))}
                          className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-gray-300 w-20 font-mono focus:outline-none focus:border-gray-500"
                        />
                      </>
                    )}
                  </div>

                  <label className="flex items-center gap-1 text-xs text-gray-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scaleConfig.logScale}
                      onChange={(e) => setScaleConfig(prev => ({ ...prev, logScale: e.target.checked }))}
                      className="accent-blue-500"
                    />
                    Log
                  </label>
                </div>
              </div>

              {/* Heatmap */}
              {loading && !sliceData ? (
                <div className="flex items-center justify-center h-64 text-gray-600">
                  Loading slice...
                </div>
              ) : sliceData ? (
                <div className="relative">
                  <div
                    className="absolute inset-0 bg-gray-950/60 flex items-center justify-center z-10 pointer-events-none transition-opacity duration-150"
                    style={{ opacity: showLoadingOverlay ? 1 : 0 }}
                  >
                    <span className="text-gray-400 text-sm">Loading...</span>
                  </div>
                  <div className="relative">
                    <Heatmap
                      slice={sliceData}
                      ramp={ramp}
                      scale={scaleConfig}
                      onClick={handleHeatmapClick}
                    />
                    {blendSlice && (
                      <div ref={blendRef} className="absolute top-0 left-0 w-full pointer-events-none" style={{ opacity: 0 }}>
                        <HeatmapCanvas slice={blendSlice} ramp={ramp} scale={scaleConfig} />
                      </div>
                    )}
                    {geoInfo && (
                      <MapOverlay
                        width={sliceData.width}
                        height={sliceData.height}
                        lonMin={geoInfo.lonMin}
                        lonMax={geoInfo.lonMax}
                        latMin={geoInfo.latMin}
                        latMax={geoInfo.latMax}
                      />
                    )}
                  </div>
                  <div className="mt-2 flex items-center gap-4">
                    <span className="text-xs text-gray-600 font-mono">
                      {sliceData.dimY} ({sliceData.height}) x {sliceData.dimX} ({sliceData.width})
                    </span>
                    {geoInfo
                      ? <span className="text-xs text-green-600">Geographic overlay active</span>
                      : <span className="text-xs text-gray-600">Click heatmap for cross-section</span>
                    }
                  </div>
                </div>
              ) : null}

              {/* Bottom panels: histogram + line chart */}
              <div className="flex gap-4 flex-wrap">
                {showHistogram && histogram && (
                  <div className="flex-1 min-w-[280px]">
                    <div className="flex items-center justify-between mb-1">
                      <h3 className="text-xs text-gray-500 uppercase tracking-wider">Distribution</h3>
                      <button
                        className="text-xs text-gray-600 hover:text-gray-400"
                        onClick={() => setShowHistogram(false)}
                      >
                        hide
                      </button>
                    </div>
                    <div className="bg-gray-900 rounded p-2 border border-gray-800">
                      <Histogram data={histogram} />
                    </div>
                  </div>
                )}

                {showLine && lineData && (
                  <div className="flex-1 min-w-[280px]">
                    <div className="flex items-center justify-between mb-1">
                      <h3 className="text-xs text-gray-500 uppercase tracking-wider">
                        Cross-section along {lineAxis}
                      </h3>
                      <button
                        className="text-xs text-gray-600 hover:text-gray-400"
                        onClick={() => { setShowLine(false); setLineData(null) }}
                      >
                        hide
                      </button>
                    </div>
                    <div className="bg-gray-900 rounded p-2 border border-gray-800">
                      <LineChart data={lineData} />
                    </div>
                  </div>
                )}
              </div>

              {(!showHistogram || !showLine) && (histogram || lineData) && (
                <div className="flex gap-2">
                  {!showHistogram && histogram && (
                    <button
                      className="text-xs text-gray-600 hover:text-gray-400 border border-gray-800 px-2 py-1 rounded"
                      onClick={() => setShowHistogram(true)}
                    >
                      Show distribution
                    </button>
                  )}
                  {!showLine && lineData && (
                    <button
                      className="text-xs text-gray-600 hover:text-gray-400 border border-gray-800 px-2 py-1 rounded"
                      onClick={() => setShowLine(true)}
                    >
                      Show cross-section
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

export default App
