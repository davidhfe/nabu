# Nabu — Spec

## Vision

A modern, web-based NetCDF file viewer that replaces desktop tools like NASA Panoply.
Drop a `.nc` file, explore it in the browser. Fast, clean, actually pleasant to use.

Go backend does the heavy lifting (parsing, slicing, aggregation, downsampling).
Vite+React frontend handles visualization and interaction.

The long-term aspiration is a tool good enough to open-source and actually use
day-to-day in place of Panoply.

---

## Core Requirements

### File Handling
- Upload `.nc` files via drag-and-drop or file picker
- Support NetCDF-3 classic format (priority) and NetCDF-4/HDF5 (stretch)
- Handle large files (multi-GB) via memory-mapped or streaming access
- Display file metadata: global attributes, dimension list, variable list
- Support opening multiple files in a session

### Variable Explorer
- List all variables with their dimensions, data types, and attributes
- Show dimension details: name, size, coordinate values (or range)
- Quick summary stats per variable: min, max, mean, fill/missing value
- Search/filter variables by name

### 2D Slice Visualization (Primary View)
- Select a variable → automatically pick the last 2 dimensions for the initial view
- Heatmap rendering with configurable color ramps (sequential, diverging, categorical)
- Dimension sliders for all non-visualized dimensions (e.g., time, altitude)
- Smooth scrubbing — dragging a time slider should feel interactive, not laggy
- Color scale controls: auto-range, manual min/max, log scale
- Mouse-over value readout (lat, lon, value at cursor)

### 1D Visualization
- Line chart for any 1D slice (e.g., temperature over time at a fixed point)
- Click a point on a 2D heatmap → see 1D cross-sections through that point
- Multiple traces on one chart for comparison

### Geographic Overlay
- When a variable has recognizable lat/lon dimensions, overlay on a world map
- Equirectangular projection as the baseline (simple, correct enough)
- Coastline/country border outlines for reference
- Pan and zoom

### Server-Side Computation
- **Slicing**: extract arbitrary hyperslabs from N-dimensional variables
- **Downsampling**: reduce resolution to match viewport (don't send 10M points to browser)
- **Statistics**: min, max, mean, std dev, histogram — computed per-slice or per-variable
- **Aggregation**: reduce along a dimension (e.g., mean over all time steps)

### Performance Targets
- File metadata should load in < 1 second for files up to 5 GB
- 2D slice rendering should feel interactive (< 200ms for a typical 1000x1000 grid)
- Dimension scrubbing should stream slices fast enough to feel fluid
- Memory usage should not blow up — stream/mmap, don't load entire files into RAM

---

## Architecture

### Backend — Go + Chi

```
server/
├── main.go              # Entry point, router setup
├── go.mod
├── internal/
│   ├── netcdf/          # NetCDF parsing and data access
│   ├── slicer/          # Hyperslab extraction, downsampling
│   ├── stats/           # Statistical computations
│   └── api/             # HTTP handlers
└── testdata/            # Sample .nc files
```

**Key decisions:**
- Chi router for REST API — stdlib-compatible, clean middleware
- Pure Go NetCDF reader if feasible, CGo binding to libnetcdf as fallback
- REST for metadata and one-shot slices
- WebSocket for streaming during dimension scrubbing (optional, optimize later)
- Return slice data as JSON for small payloads, binary (Float32Array) for large grids

**API shape (rough):**
```
POST   /api/files/upload          → file ID + metadata
GET    /api/files/:id/metadata    → dimensions, variables, attributes
GET    /api/files/:id/variables/:var/slice?dim1=0&dim2=:&dim3=:  → 2D data
GET    /api/files/:id/variables/:var/stats   → summary statistics
GET    /api/files/:id/variables/:var/histogram?bins=50  → histogram data
```

### Frontend — Vite + React + TypeScript

```
client/
├── package.json
├── vite.config.ts
├── tsconfig.json
├── index.html
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── api/             # Backend API client
    ├── components/
    │   ├── FileUpload/
    │   ├── VariableList/
    │   ├── SliceView/   # 2D heatmap canvas
    │   ├── LineChart/
    │   ├── DimensionSlider/
    │   ├── ColorRamp/
    │   ├── StatsPanel/
    │   └── MapOverlay/
    └── hooks/
```

**Key decisions:**
- Canvas-based heatmap rendering (not SVG — too slow for large grids)
- A lightweight chart library for line charts (e.g., lightweight-charts, uplot, or raw canvas)
- Deck.gl or Leaflet for map overlay (evaluate complexity tradeoff)
- TypeScript everywhere, strict mode
- Tailwind or similar utility CSS — nothing heavy

### Monorepo Layout

```
nabu/
├── SPEC.md
├── CLAUDE.md
├── server/          # Go module
├── client/          # Vite project
├── testdata/        # Shared test .nc files
└── scripts/         # Dev helpers (run both, download sample data, etc.)
```

---

## Non-Goals (for now)

These are explicitly out of scope for the initial build:

- **Multi-file comparison** (side-by-side panels) — do single-file well first
- **Data editing / writing** — read-only viewer
- **Remote data access** (OPeNDAP, S3, THREDDS) — local files only
- **User accounts, auth, sharing** — single-user local tool
- **Animation / movie export** — scrub manually for now
- **3D volume rendering** — stick to 2D slices
- **Derived variables / math expressions** — show what's in the file

---

## Stretch Goals

Nice to have if the core is solid:

- **Multiple panels** — view two variables side by side from the same file
- **Export** — download current slice as PNG or CSV
- **URL-shareable views** — encode file + variable + slice in URL params
- **Colorblind-safe palettes** — good default color ramp choices
- **Keyboard shortcuts** — arrow keys to step through time, etc.
- **Dark mode** — of course

---

## Sample Data for Development

Good test files to use during development:
- ERA5 reanalysis (temperature, pressure, wind — lat/lon/time/level)
- Any CMIP6 model output
- NASA Earthdata files
- Can generate synthetic test files with Python/xarray for CI

Small synthetic files should be committed to `testdata/`.
Larger real-world files go in a `.gitignore`d directory or are downloaded by a script.

---

## Success Criteria

The tool is "done enough" when you can:

1. Drop a `.nc` file onto the page
2. See all variables and dimensions listed
3. Click a variable and see a heatmap of a 2D slice
4. Scrub through a third dimension (e.g., time) with a slider and see it update fluidly
5. Hover over the heatmap and see coordinates + value
6. See basic stats for the current slice
7. For geo data, see the heatmap overlaid on a world map with coastlines

That's the MVP. Everything else is polish.
