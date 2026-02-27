import type { FileInfo, MetadataResponse, SliceResult, Stats, HistogramData, LineResult } from './types'

const BASE = '/api'

export async function uploadFile(file: File): Promise<FileInfo> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${BASE}/files/upload`, { method: 'POST', body: form })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function getMetadata(fileId: string): Promise<MetadataResponse> {
  const res = await fetch(`${BASE}/files/${fileId}/metadata`)
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function getSlice(
  fileId: string,
  varName: string,
  dimIndices?: Record<string, number>
): Promise<SliceResult> {
  let url = `${BASE}/files/${fileId}/variables/${varName}/slice`
  if (dimIndices) {
    const pairs = Object.entries(dimIndices).map(([k, v]) => `${k}:${v}`)
    if (pairs.length > 0) {
      url += `?dims=${pairs.join(',')}`
    }
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function getStats(fileId: string, varName: string): Promise<Stats> {
  const res = await fetch(`${BASE}/files/${fileId}/variables/${varName}/stats`)
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function getHistogram(
  fileId: string,
  varName: string,
  bins = 50
): Promise<HistogramData> {
  const res = await fetch(`${BASE}/files/${fileId}/variables/${varName}/histogram?bins=${bins}`)
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function getLine(
  fileId: string,
  varName: string,
  dimIndices: Record<string, number>
): Promise<LineResult> {
  const pairs = Object.entries(dimIndices).map(([k, v]) => `${k}:${v}`)
  const url = `${BASE}/files/${fileId}/variables/${varName}/line?dims=${pairs.join(',')}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}
