import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  RedFormat,
  RGBAFormat,
  UnsignedByteType
} from 'three'

export interface LocalWeatherTextureParameters {
  width?: number
  height?: number
  seed?: number
  coverage?: number
  precipitation?: number
  fronts?: number
}

function fract(value: number): number {
  return value - Math.floor(value)
}

function hash(x: number, y: number, seed: number): number {
  return fract(Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123)
}

function smoothNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash(ix, iy, seed)
  const b = hash(ix + 1, iy, seed)
  const c = hash(ix, iy + 1, seed)
  const d = hash(ix + 1, iy + 1, seed)
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy
}

function fbm(x: number, y: number, seed: number): number {
  let value = 0
  let amplitude = 0.5
  let frequency = 1
  for (let i = 0; i < 5; ++i) {
    value +=
      smoothNoise(x * frequency, y * frequency, seed + i * 13.1) * amplitude
    frequency *= 2
    amplitude *= 0.5
  }
  return value
}

export class LocalWeatherTexture extends DataTexture {
  readonly textureWidth: number
  readonly textureHeight: number
  readonly data: Uint8Array

  constructor({
    width = 256,
    height = 256,
    seed = 1,
    coverage = 0.55,
    precipitation = 0.2,
    fronts = 0.35
  }: LocalWeatherTextureParameters = {}) {
    const data = new Uint8Array(width * height * 4)
    super(data, width, height, RGBAFormat, UnsignedByteType)
    this.textureWidth = width
    this.textureHeight = height
    this.data = data
    this.generate({ seed, coverage, precipitation, fronts })
    this.wrapS = ClampToEdgeWrapping
    this.wrapT = ClampToEdgeWrapping
    this.minFilter = LinearFilter
    this.magFilter = LinearFilter
    this.needsUpdate = true
  }

  generate({
    seed = 1,
    coverage = 0.55,
    precipitation = 0.2,
    fronts = 0.35
  }: Omit<LocalWeatherTextureParameters, 'width' | 'height'> = {}): void {
    const coverageBias = 1 - coverage
    for (let y = 0; y < this.textureHeight; ++y) {
      for (let x = 0; x < this.textureWidth; ++x) {
        const u = x / this.textureWidth
        const v = y / this.textureHeight
        const base = fbm(u * 5, v * 5, seed)
        const detail = fbm(u * 24, v * 24, seed + 100)
        const front = Math.sin(
          (u * 3 + v * 2 + fbm(u * 2, v * 2, seed + 200) * 2) * Math.PI
        )
        const cover = Math.min(
          Math.max(
            (base + detail * 0.35 + front * fronts - coverageBias) /
              Math.max(coverage, 0.001),
            0
          ),
          1
        )
        const rain = Math.min(
          Math.max(
            (cover - 0.65) * 2 +
              precipitation * fbm(u * 12, v * 12, seed + 300),
            0
          ),
          1
        )
        const type = Math.min(Math.max(fbm(u * 3, v * 3, seed + 400), 0), 1)
        const i = (y * this.textureWidth + x) * 4
        this.data[i] = Math.round(cover * 255)
        this.data[i + 1] = Math.round(rain * 255)
        this.data[i + 2] = Math.round(type * 255)
        this.data[i + 3] = 255
      }
    }
    this.needsUpdate = true
  }
}
