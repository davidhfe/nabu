// Color ramp definitions using color stops with linear interpolation.
// Each ramp is an array of [position, r, g, b] where position is 0-1.

type ColorStop = [number, number, number, number] // [t, r, g, b]
export type ColorRamp = {
  name: string
  stops: ColorStop[]
  type: 'sequential' | 'diverging'
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function sampleRamp(ramp: ColorRamp, t: number): [number, number, number] {
  t = Math.max(0, Math.min(1, t))
  const stops = ramp.stops
  if (t <= stops[0][0]) return [stops[0][1], stops[0][2], stops[0][3]]
  if (t >= stops[stops.length - 1][0]) {
    const last = stops[stops.length - 1]
    return [last[1], last[2], last[3]]
  }
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i][0] && t <= stops[i + 1][0]) {
      const frac = (t - stops[i][0]) / (stops[i + 1][0] - stops[i][0])
      return [
        Math.round(lerp(stops[i][1], stops[i + 1][1], frac)),
        Math.round(lerp(stops[i][2], stops[i + 1][2], frac)),
        Math.round(lerp(stops[i][3], stops[i + 1][3], frac)),
      ]
    }
  }
  const last = stops[stops.length - 1]
  return [last[1], last[2], last[3]]
}

// Build a 256-entry lookup table for fast rendering
export function buildLUT(ramp: ColorRamp): Uint8Array {
  const lut = new Uint8Array(256 * 3)
  for (let i = 0; i < 256; i++) {
    const [r, g, b] = sampleRamp(ramp, i / 255)
    lut[i * 3] = r
    lut[i * 3 + 1] = g
    lut[i * 3 + 2] = b
  }
  return lut
}

export const RAMPS: ColorRamp[] = [
  {
    name: 'Viridis',
    type: 'sequential',
    stops: [
      [0.0, 68, 1, 84],
      [0.13, 71, 44, 122],
      [0.25, 59, 81, 139],
      [0.38, 44, 113, 142],
      [0.5, 33, 144, 141],
      [0.63, 39, 173, 129],
      [0.75, 92, 200, 99],
      [0.88, 170, 220, 50],
      [1.0, 253, 231, 37],
    ],
  },
  {
    name: 'Inferno',
    type: 'sequential',
    stops: [
      [0.0, 0, 0, 4],
      [0.13, 31, 12, 72],
      [0.25, 85, 15, 109],
      [0.38, 136, 34, 106],
      [0.5, 186, 54, 85],
      [0.63, 227, 89, 51],
      [0.75, 249, 140, 10],
      [0.88, 249, 201, 50],
      [1.0, 252, 255, 164],
    ],
  },
  {
    name: 'Plasma',
    type: 'sequential',
    stops: [
      [0.0, 13, 8, 135],
      [0.13, 75, 3, 161],
      [0.25, 125, 3, 168],
      [0.38, 168, 34, 150],
      [0.5, 203, 70, 121],
      [0.63, 229, 107, 93],
      [0.75, 248, 148, 65],
      [0.88, 253, 195, 40],
      [1.0, 240, 249, 33],
    ],
  },
  {
    name: 'Magma',
    type: 'sequential',
    stops: [
      [0.0, 0, 0, 4],
      [0.13, 28, 16, 68],
      [0.25, 79, 18, 123],
      [0.38, 129, 37, 129],
      [0.5, 181, 54, 122],
      [0.63, 229, 80, 100],
      [0.75, 251, 135, 97],
      [0.88, 254, 194, 140],
      [1.0, 252, 253, 191],
    ],
  },
  {
    name: 'Coolwarm',
    type: 'diverging',
    stops: [
      [0.0, 59, 76, 192],
      [0.25, 124, 159, 230],
      [0.5, 221, 221, 221],
      [0.75, 222, 130, 114],
      [1.0, 180, 4, 38],
    ],
  },
  {
    name: 'RdYlBu',
    type: 'diverging',
    stops: [
      [0.0, 165, 0, 38],
      [0.1, 215, 48, 39],
      [0.2, 244, 109, 67],
      [0.3, 253, 174, 97],
      [0.4, 254, 224, 144],
      [0.5, 255, 255, 191],
      [0.6, 224, 243, 248],
      [0.7, 171, 217, 233],
      [0.8, 116, 173, 209],
      [0.9, 69, 117, 180],
      [1.0, 49, 54, 149],
    ],
  },
  {
    name: 'Grayscale',
    type: 'sequential',
    stops: [
      [0.0, 0, 0, 0],
      [1.0, 255, 255, 255],
    ],
  },
  {
    name: 'Turbo',
    type: 'sequential',
    stops: [
      [0.0, 48, 18, 59],
      [0.07, 50, 55, 162],
      [0.14, 31, 104, 225],
      [0.21, 14, 155, 247],
      [0.28, 29, 200, 217],
      [0.36, 72, 233, 165],
      [0.43, 131, 252, 108],
      [0.5, 185, 253, 63],
      [0.57, 227, 236, 32],
      [0.64, 252, 205, 22],
      [0.71, 255, 164, 18],
      [0.79, 241, 117, 14],
      [0.86, 211, 68, 8],
      [0.93, 168, 25, 5],
      [1.0, 122, 4, 3],
    ],
  },
]

export function getRampByName(name: string): ColorRamp {
  return RAMPS.find(r => r.name === name) ?? RAMPS[0]
}
