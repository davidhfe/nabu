const SPEEDS = [1, 2, 4, 8, 16]

interface Props {
  dimName: string
  maxIndex: number
  currentIndex: number
  playing: boolean
  speed: number
  onIndexChange: (index: number) => void
  onTogglePlay: () => void
  onSpeedChange: (speed: number) => void
}

export function DimensionSlider({
  dimName, maxIndex, currentIndex, playing, speed,
  onIndexChange, onTogglePlay, onSpeedChange,
}: Props) {
  return (
    <div className="flex items-center gap-1.5">
      <label className="text-sm text-gray-400 w-16 flex-shrink-0">{dimName}</label>

      {/* Step back */}
      <button
        className="w-6 h-6 flex items-center justify-center text-gray-500 hover:text-gray-200 rounded hover:bg-gray-800/80 transition-colors"
        onClick={() => onIndexChange(Math.max(0, currentIndex - 1))}
        title="Step backward (←)"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="7,1 3,5 7,9" />
        </svg>
      </button>

      {/* Slider */}
      <input
        type="range"
        min={0}
        max={maxIndex}
        value={currentIndex}
        onChange={(e) => onIndexChange(parseInt(e.target.value))}
        className="flex-1 min-w-[100px] accent-blue-500"
      />

      {/* Step forward */}
      <button
        className="w-6 h-6 flex items-center justify-center text-gray-500 hover:text-gray-200 rounded hover:bg-gray-800/80 transition-colors"
        onClick={() => onIndexChange(Math.min(maxIndex, currentIndex + 1))}
        title="Step forward (→)"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="3,1 7,5 3,9" />
        </svg>
      </button>

      {/* Index display */}
      <span className="text-xs text-gray-500 font-mono w-14 text-center flex-shrink-0 tabular-nums">
        {currentIndex}/{maxIndex}
      </span>

      {/* Play/Pause + Speed */}
      {maxIndex > 0 && (
        <>
          <button
            className={`w-7 h-7 flex items-center justify-center rounded transition-all ${
              playing
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/25'
                : 'text-gray-400 hover:text-white hover:bg-gray-800'
            }`}
            onClick={onTogglePlay}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
          >
            {playing ? (
              <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor">
                <rect x="0" y="0" width="3" height="12" rx="0.5" />
                <rect x="7" y="0" width="3" height="12" rx="0.5" />
              </svg>
            ) : (
              <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor">
                <polygon points="0,0 10,6 0,12" />
              </svg>
            )}
          </button>

          <button
            className="text-xs text-gray-500 hover:text-gray-300 font-mono px-1 transition-colors"
            onClick={() => {
              const idx = SPEEDS.indexOf(speed)
              onSpeedChange(SPEEDS[(idx + 1) % SPEEDS.length])
            }}
            title="Change playback speed (click to cycle)"
          >
            {speed}x
          </button>
        </>
      )}
    </div>
  )
}
