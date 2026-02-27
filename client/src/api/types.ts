export interface FileInfo {
  id: string
  name: string
  size: number
}

export interface Dimension {
  name: string
  length: number
}

export interface Attribute {
  name: string
  value: unknown
  type: string
}

export interface VarInfo {
  name: string
  type: string
  dimensions: string[]
  shape: number[]
  attributes: Attribute[]
}

export interface NetCDFMetadata {
  dimensions: Dimension[]
  variables: VarInfo[]
  attributes: Attribute[]
}

export interface MetadataResponse {
  fileId: string
  fileName: string
  metadata: NetCDFMetadata
}

export interface SliceResult {
  width: number
  height: number
  dimX: string
  dimY: string
  coordX?: number[]
  coordY?: number[]
  data: (number | null)[]
  min: number
  max: number
}

export interface Stats {
  min: number
  max: number
  mean: number
  stddev: number
  count: number
}

export interface HistogramBin {
  min: number
  max: number
  count: number
}

export interface HistogramData {
  bins: HistogramBin[]
  totalCount: number
}

export interface LineResult {
  axis: string
  coords?: number[]
  values: (number | null)[]
  min: number
  max: number
}
