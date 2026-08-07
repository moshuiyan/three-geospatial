/**
 * WeatherSystem.ts
 *
 * A self-contained, configurable cloud-weather rendering system built on
 * @takram/three-geospatial. Wraps CloudsEffect + AerialPerspectiveEffect +
 * NormalPass + PrecomputedTexturesGenerator and exposes:
 *
 * - Constructor options grouped by functional module
 * - Typed setter API for runtime tweaks
 * - InitGui(gui) to attach a lil-gui panel
 * - Update(timestamp) to call each frame
 * - Dispose() for cleanup
 *
 * Usage example:
 *
 * Const system = new WeatherSystem(camera, renderer, scene, { clouds: {
 * coverage: 0.5 }, layer: { altitude: 1500 }, wind: { windX: 100, windY: 50 },
 * // clouds drift NE rendering: { lightShafts: true }, })
 *
 * Await system.init() // precompute LUTs system.initGui(new GUI()) // optional
 * debug panel
 *
 * Renderer.setAnimationLoop(() => { system.update(Date.now()) // pass current
 * timestamp (ms) system.render() })
 */

import type GUI from 'lil-gui'
import {
  EffectComposer,
  EffectPass,
  NormalPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode
} from 'postprocessing'
import {
  Data3DTexture,
  HalfFloatType,
  NearestFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer
} from 'three'

import {
  AerialPerspectiveEffect,
  AtmosphereParameters,
  getMoonDirectionECEF,
  getSunDirectionECEF,
  PrecomputedTexturesGenerator
} from '../src/atmosphere'
import {
  CloudsEffect,
  CloudShape,
  CloudShapeDetail,
  LocalWeather,
  Turbulence
} from '../src/clouds'
import type { CloudsEffectChangeEvent } from '../src/clouds/CloudsEffect'
import type { QualityPreset } from '../src/clouds/qualityPresets'

// ---------------------------------------------------------------------------
// Options — each sub-object maps to one functional module
// ---------------------------------------------------------------------------

/** Initial cloud appearance parameters */
export interface CloudsOptions {
  /** 0–1, default 0.4 */
  coverage?: number
  /** 'low' | 'medium' | 'high' | 'ultra', default 'high' */
  qualityPreset?: QualityPreset
  /** Enable per-frame texture regeneration, default true */
  animate?: boolean
}

/** Rendering quality & features */
export interface RenderingOptions {
  /** Render resolution relative to canvas size: 0.5 | 0.75 | 1, default 0.5 */
  resolutionScale?: number
  /** Enable temporal upscaling (TAA), default true */
  temporalUpscale?: boolean
  /** Enable volumetric light shafts (god-rays), default true */
  lightShafts?: boolean
  /** Enable high-frequency shape detail noise, default false */
  shapeDetail?: boolean
  /** Enable turbulence displacement, default true */
  turbulence?: boolean
  /** Enable haze effect, default true */
  haze?: boolean
}

/** Single-scattering / phase-function coefficients */
export interface ScatteringOptions {
  scatteringCoefficient?: number
  absorptionCoefficient?: number
  scatterAnisotropy1?: number
  scatterAnisotropy2?: number
  scatterAnisotropyMix?: number
  skyLightScale?: number
  groundBounceScale?: number
  powderScale?: number
  powderExponent?: number
}

/**
 * Cloud layer geometry. The system ships with 4 default layers at different
 * altitudes; these options move/scale all layers together while preserving
 * their relative structure.
 */
export interface LayerOptions {
  /**
   * Move all layers so that layer-0 sits at this altitude (m). Relative layer
   * spacing is preserved.
   */
  altitude?: number
  /** Scale all layer heights proportionally. 1.0 = unchanged, default 1. */
  thicknessScale?: number
}

/** Cascaded shadow-map parameters */
export interface ShadowOptions {
  /** Shadow cascade count 1–4, default 4 */
  cascadeCount?: number
  /** Shadow map resolution (pixels per side), default 512 */
  mapSize?: number
  /** Cascade split strategy, default 'practical' */
  splitMode?: 'practical' | 'uniform' | 'logarithmic'
  /** Blend factor between uniform and logarithmic splits 0–1, default 0.5 */
  splitLambda?: number
  /** Maximum shadow distance (m), default 100 000 和相机的far保持一致即可 */
  maxFar?: number
}

/** Atmosphere & sun parameters */
export interface AtmosphereOptions {
  /**
   * Sun disc angular radius in radians, default 0.004675 (~real sun). Increase
   * to 0.01–0.02 for a more visible sun disc.
   */
  sunAngularRadius?: number
}

/** Wind / cloud movement */
export interface WindOptions {
  /**
   * Wind velocity in X direction (m/s). Positive = clouds drift east. Default
   * 0. Directly sets `localWeatherVelocity.x` (localWeather texture scroll
   * speed).
   */
  windX?: number
  /**
   * Wind velocity in Y direction (m/s). Positive = clouds drift north. Default
   * 0. Directly sets `localWeatherVelocity.y`.
   */
  windY?: number
  /**
   * Manual cloud layer offset X (world units). Directly sets
   * `localWeatherOffset.x` — snaps the cloud layer to a fixed position without
   * animation. Default 0.
   */
  offsetX?: number
  /**
   * Manual cloud layer offset Y (world units). Directly sets
   * `localWeatherOffset.y`. Default 0.
   */
  offsetY?: number
}

/** Texture repeat, offset, and displacement parameters */
export interface TextureOptions {
  /** Local weather texture repeat (scalar), default from engine */
  localWeatherRepeat?: number
  /** Shape texture repeat (scalar), default ~0.0002 */
  shapeRepeat?: number
  shapeOffsetX?: number
  shapeOffsetY?: number
  shapeOffsetZ?: number
  /** Shape detail texture repeat (scalar), default ~0.002 */
  shapeDetailRepeat?: number
  shapeDetailOffsetX?: number
  shapeDetailOffsetY?: number
  shapeDetailOffsetZ?: number
  /** Turbulence texture repeat (scalar), default from engine */
  turbulenceRepeat?: number
  /** Turbulence displacement magnitude, default from engine */
  turbulenceDisplacement?: number
}

/** Top-level options for WeatherSystem */
export interface WeatherSystemOptions {
  /**
   * External EffectComposer. When provided the system appends its passes to it.
   * When omitted the system creates its own internal composer; call
   * system.render() in the animation loop.
   */
  composer?: EffectComposer

  clouds?: CloudsOptions
  rendering?: RenderingOptions
  scattering?: ScatteringOptions
  layer?: LayerOptions
  shadow?: ShadowOptions
  atmosphere?: AtmosphereOptions
  wind?: WindOptions
  texture?: TextureOptions
}

// ---------------------------------------------------------------------------
// Module-level defaults (override per-field in options)
// ---------------------------------------------------------------------------

const DEFAULT_CLOUDS: Required<CloudsOptions> = {
  coverage: 0.4,
  qualityPreset: 'high',
  animate: true
}

const DEFAULT_RENDERING: Required<RenderingOptions> = {
  resolutionScale: 0.5,
  temporalUpscale: true,
  lightShafts: true,
  shapeDetail: false,
  turbulence: true,
  haze: true
}

const DEFAULT_SCATTERING: Required<ScatteringOptions> = {
  scatteringCoefficient: 1,
  absorptionCoefficient: 0.02,
  scatterAnisotropy1: 0.7,
  scatterAnisotropy2: -0.2,
  scatterAnisotropyMix: 0.5,
  skyLightScale: 1,
  groundBounceScale: 1,
  powderScale: 0.5,
  powderExponent: 200
}

const DEFAULT_LAYER: Required<LayerOptions> = {
  altitude: -1, // sentinel: use CloudsEffect defaults
  thicknessScale: 1
}

const DEFAULT_SHADOW: Required<ShadowOptions> = {
  cascadeCount: 4,
  mapSize: 512,
  splitMode: 'practical',
  splitLambda: 0.5,
  maxFar: 100_000
}

const DEFAULT_ATMOSPHERE: Required<AtmosphereOptions> = {
  sunAngularRadius: 0.004675
}

const DEFAULT_WIND: Required<WindOptions> = {
  windX: 0,
  windY: 0,
  offsetX: 0,
  offsetY: 0
}

// ---------------------------------------------------------------------------
// STBN helper — random blue noise fallback when no proper STBN asset is loaded
// ---------------------------------------------------------------------------
function createSTBNDummy(): Data3DTexture {
  const W = 128,
    H = 128,
    D = 64
  const data = new Uint8Array(W * H * D)
  for (let i = 0; i < data.length; i++)
    data[i] = Math.floor(Math.random() * 256)
  const tex = new Data3DTexture(data, W, H, D)
  tex.format = RedFormat
  tex.minFilter = NearestFilter
  tex.magFilter = NearestFilter
  tex.wrapS = tex.wrapT = tex.wrapR = RepeatWrapping
  tex.colorSpace = NoColorSpace
  tex.needsUpdate = true
  return tex
}

// ---------------------------------------------------------------------------
// WeatherSystem
// ---------------------------------------------------------------------------

export class WeatherSystem {
  // ---- atmosphere ----
  readonly atmosphereParams: AtmosphereParameters
  readonly aerialPerspective: AerialPerspectiveEffect
  readonly generator: PrecomputedTexturesGenerator

  // ---- clouds ----
  readonly cloudsEffect: CloudsEffect
  readonly localWeather: LocalWeather
  readonly shape: CloudShape
  readonly shapeDetail: CloudShapeDetail
  readonly turbulence: Turbulence

  // ---- post-process ----
  readonly composer: EffectComposer
  readonly normalPass: NormalPass

  // ---- internal state ----
  private _animate: boolean
  private _lightShafts: boolean
  private _windX: number
  private _windY: number
  private _offsetX: number
  private _offsetY: number
  private _initialized = false

  // Snapshot of layer structure at construction time
  private readonly _initialLayers: Array<{ altitude: number; height: number }>
  private _baseAltitude: number
  private readonly _initialHeights: number[]
  private readonly _initialBaseThickness: number
  private _baseThickness: number

  // External time offset (set by GUI time folder)
  private _timeOffsetMs = 0

  // Frame temporaries
  private readonly _sunDirection = new Vector3()
  private readonly _moonDirection = new Vector3()

  log = false // 开启日志

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    options: WeatherSystemOptions = {}
  ) {
    // Merge option sub-objects with module defaults
    const clouds = { ...DEFAULT_CLOUDS, ...options.clouds }
    const rendering = { ...DEFAULT_RENDERING, ...options.rendering }
    const scattering = { ...DEFAULT_SCATTERING, ...options.scattering }
    const layer = { ...DEFAULT_LAYER, ...options.layer }
    const shadow = { ...DEFAULT_SHADOW, ...options.shadow }
    const atmosphere = { ...DEFAULT_ATMOSPHERE, ...options.atmosphere }
    const wind = { ...DEFAULT_WIND, ...options.wind }
    const texture = options.texture ?? {}

    // ---- atmosphere params ----
    this.atmosphereParams = AtmosphereParameters.DEFAULT
    this.atmosphereParams.sunAngularRadius = atmosphere.sunAngularRadius

    // ---- procedural textures ----
    this.localWeather = new LocalWeather()
    this.shape = new CloudShape()
    this.shapeDetail = new CloudShapeDetail()
    this.turbulence = new Turbulence()

    const stbn = createSTBNDummy()

    // ---- CloudsEffect ----
    this.cloudsEffect = new CloudsEffect(camera, {}, this.atmosphereParams)
    this.cloudsEffect.stbnTexture = stbn
    this.cloudsEffect.localWeatherTexture = this.localWeather
    this.cloudsEffect.shapeTexture = this.shape
    this.cloudsEffect.shapeDetailTexture = this.shapeDetail
    this.cloudsEffect.turbulenceTexture = this.turbulence
    this.cloudsEffect.skipRendering = false
    this.cloudsEffect.correctAltitude = true

    // Apply clouds options
    this.cloudsEffect.coverage = clouds.coverage
    this.cloudsEffect.qualityPreset = clouds.qualityPreset
    this._animate = clouds.animate

    // Apply rendering options
    this.cloudsEffect.resolutionScale = rendering.resolutionScale
    this.cloudsEffect.temporalUpscale = rendering.temporalUpscale
    this._lightShafts = rendering.lightShafts
    this.cloudsEffect.lightShafts = rendering.lightShafts
    this.cloudsEffect.shapeDetail = rendering.shapeDetail
    this.cloudsEffect.turbulence = rendering.turbulence
    this.cloudsEffect.haze = rendering.haze

    // Apply scattering options
    this.cloudsEffect.scatteringCoefficient = scattering.scatteringCoefficient
    this.cloudsEffect.absorptionCoefficient = scattering.absorptionCoefficient
    this.cloudsEffect.scatterAnisotropy1 = scattering.scatterAnisotropy1
    this.cloudsEffect.scatterAnisotropy2 = scattering.scatterAnisotropy2
    this.cloudsEffect.scatterAnisotropyMix = scattering.scatterAnisotropyMix
    this.cloudsEffect.skyLightScale = scattering.skyLightScale
    this.cloudsEffect.groundBounceScale = scattering.groundBounceScale
    this.cloudsEffect.powderScale = scattering.powderScale
    this.cloudsEffect.powderExponent = scattering.powderExponent

    // Apply shadow options
    this.cloudsEffect.shadow.cascadeCount = shadow.cascadeCount
    this.cloudsEffect.shadow.mapSize = new Vector2(
      shadow.mapSize,
      shadow.mapSize
    )
    this.cloudsEffect.shadow.splitMode = shadow.splitMode
    this.cloudsEffect.shadow.splitLambda = shadow.splitLambda
    this.cloudsEffect.shadow.maxFar = shadow.maxFar

    // ---- AerialPerspectiveEffect ----
    this.aerialPerspective = new AerialPerspectiveEffect(camera, { sky: true })
    this.aerialPerspective.sunLight = true
    this.aerialPerspective.skyLight = true
    this.aerialPerspective.stbnTexture = stbn

    // ---- NormalPass ----
    this.normalPass = new NormalPass(scene, camera)
    this.aerialPerspective.normalBuffer = this.normalPass.texture

    // ---- Cloud shadow chain ----
    this.cloudsEffect.events.addEventListener(
      'change',
      (event: CloudsEffectChangeEvent) => {
        switch (event.property) {
          case 'atmosphereOverlay':
            this.aerialPerspective.overlay = this.cloudsEffect.atmosphereOverlay
            break
          case 'atmosphereShadow':
            this.aerialPerspective.shadow = this.cloudsEffect.atmosphereShadow
            break
          case 'atmosphereShadowLength':
            this.aerialPerspective.shadowLength =
              this.cloudsEffect.atmosphereShadowLength
            break
        }
      }
    )

    // ---- EffectComposer ----
    this.composer =
      options.composer ??
      (() => {
        const c = new EffectComposer(renderer, {
          frameBufferType: HalfFloatType
        })
        c.addPass(new RenderPass(scene, camera))
        return c
      })()

    if (!options.composer) {
      this.composer.addPass(this.normalPass)
      this.composer.addPass(
        new EffectPass(camera, this.cloudsEffect, this.aerialPerspective)
      )
      this.composer.addPass(
        new EffectPass(
          camera,
          new ToneMappingEffect({ mode: ToneMappingMode.AGX })
        )
      )
    } else {
      options.composer.addPass(this.normalPass)
      options.composer.addPass(
        new EffectPass(camera, this.cloudsEffect, this.aerialPerspective)
      )
    }

    // ---- LUT generator ----
    this.generator = new PrecomputedTexturesGenerator(renderer)
    this._applyGeneratorTextures()

    // ---- Layer snapshots (must come after CloudsEffect is fully constructed) ----
    const layers = this.cloudsEffect.cloudLayers
    this._initialLayers = layers.map(l => ({
      altitude: l.altitude,
      height: l.height
    }))
    this._initialHeights = layers.map(l => l.height)
    this._initialBaseThickness = this._initialHeights.reduce((s, h) => s + h, 0)
    this._baseThickness = this._initialBaseThickness
    this._baseAltitude = layers[0].altitude

    // Apply layer options
    if (layer.altitude >= 0) this.setAltitude(layer.altitude)
    if (layer.thicknessScale !== 1) this.setThicknessScale(layer.thicknessScale)

    // Apply wind options
    this._windX = wind.windX
    this._windY = wind.windY
    this._offsetX = wind.offsetX
    this._offsetY = wind.offsetY
    this.cloudsEffect.localWeatherVelocity.set(this._windX, this._windY)
    this.cloudsEffect.localWeatherOffset.set(this._offsetX, this._offsetY)

    // Apply texture options (only override if explicitly provided)
    if (texture.localWeatherRepeat !== undefined)
      this.setLocalWeatherRepeat(texture.localWeatherRepeat)
    if (texture.shapeRepeat !== undefined)
      this.setShapeRepeat(texture.shapeRepeat)
    if (texture.shapeOffsetX !== undefined)
      this.setShapeOffsetX(texture.shapeOffsetX)
    if (texture.shapeOffsetY !== undefined)
      this.setShapeOffsetY(texture.shapeOffsetY)
    if (texture.shapeOffsetZ !== undefined)
      this.setShapeOffsetZ(texture.shapeOffsetZ)
    if (texture.shapeDetailRepeat !== undefined)
      this.setShapeDetailRepeat(texture.shapeDetailRepeat)
    if (texture.shapeDetailOffsetX !== undefined)
      this.setShapeDetailOffsetX(texture.shapeDetailOffsetX)
    if (texture.shapeDetailOffsetY !== undefined)
      this.setShapeDetailOffsetY(texture.shapeDetailOffsetY)
    if (texture.shapeDetailOffsetZ !== undefined)
      this.setShapeDetailOffsetZ(texture.shapeDetailOffsetZ)
    if (texture.turbulenceRepeat !== undefined)
      this.setTurbulenceRepeat(texture.turbulenceRepeat)
    if (texture.turbulenceDisplacement !== undefined)
      this.setTurbulenceDisplacement(texture.turbulenceDisplacement)
  }

  // ---------------------------------------------------------------------------
  // Initialisation (async — precompute LUTs, kick off cloud texture renders)
  // ---------------------------------------------------------------------------

  async init(onStatus?: (msg: string) => void): Promise<void> {
    if (this._initialized) return
    onStatus?.('Precomputing atmosphere LUTs…')
    await this.generator.update()
    this._applyGeneratorTextures()
    onStatus?.('Generating cloud textures…')
    this.localWeather.needsRender = true
    this.shape.needsRender = true
    this.shapeDetail.needsRender = true
    this.turbulence.needsRender = true
    this._initialized = true
    onStatus?.('Ready')
  }

  // ---------------------------------------------------------------------------
  // Per-frame update
  // ---------------------------------------------------------------------------

  update(timestamp: number): void {
    getSunDirectionECEF(timestamp, this._sunDirection)
    getMoonDirectionECEF(timestamp, this._moonDirection)

    this.aerialPerspective.sunDirection.copy(this._sunDirection)
    this.cloudsEffect.sunDirection.copy(this._sunDirection)
    this.cloudsEffect.worldToECEFMatrix.identity()
    if (this._animate) {
      this.localWeather.needsRender = true
      this.shape.needsRender = true
      this.shapeDetail.needsRender = true
      this.turbulence.needsRender = true
    }
  }

  /** Convenience: render via the internal composer (only when no external one). */
  render(): void {
    this.composer.render()
  }

  get timeOffsetMs(): number {
    return this._timeOffsetMs
  }

  // ---------------------------------------------------------------------------
  // Public parameter API (chainable setters)
  // ---------------------------------------------------------------------------

  // --- clouds ---

  get coverage(): number {
    return this.cloudsEffect.coverage
  }
  setCoverage(v: number): this {
    this.cloudsEffect.coverage = v
    return this
  }

  get qualityPreset(): QualityPreset {
    return this.cloudsEffect.qualityPreset
  }
  setQualityPreset(v: QualityPreset): this {
    this.cloudsEffect.qualityPreset = v
    this.cloudsEffect.lightShafts = this._lightShafts // re-apply after preset
    return this
  }

  get animate(): boolean {
    return this._animate
  }
  setAnimate(v: boolean): this {
    this._animate = v
    return this
  }

  // --- rendering ---

  get lightShafts(): boolean {
    return this._lightShafts
  }
  setLightShafts(v: boolean): this {
    this._lightShafts = v
    this.cloudsEffect.lightShafts = v
    return this
  }

  // --- layer ---

  /**
   * Move all cloud layers so that layer-0 sits at `altitude` (m). Relative
   * spacing between layers is preserved.
   */
  setAltitude(altitude: number): this {
    const delta = altitude - this._baseAltitude
    this._baseAltitude = altitude
    for (const layer of this.cloudsEffect.cloudLayers) layer.altitude += delta
    return this
  }

  /**
   * Scale all layer heights proportionally. 1.0 = original, 0.5 = half, 2.0 =
   * double.
   */
  setThicknessScale(scale: number): this {
    if (this._baseThickness < 1e-6) return this
    const layers = this.cloudsEffect.cloudLayers
    const target = this._baseThickness * scale
    const ratio = target / this._baseThickness
    this._baseThickness = target
    for (let i = 0; i < layers.length; i++) {
      layers[i].height = this._initialHeights[i] * ratio
    }
    return this
  }

  /** Restore all cloud layers to their default configuration. */
  resetLayers(): this {
    const layers = this.cloudsEffect.cloudLayers
    for (let i = 0; i < layers.length; i++) {
      layers[i].altitude = this._initialLayers[i].altitude
      layers[i].height = this._initialLayers[i].height
    }
    this._baseAltitude = this._initialLayers[0].altitude
    this._baseThickness = this._initialBaseThickness
    return this
  }

  // --- wind / offset ---

  /** Wind X velocity (m/s). Positive = clouds drift east. */
  get windX(): number {
    return this._windX
  }
  setWindX(v: number): this {
    this._windX = v
    this.cloudsEffect.localWeatherVelocity.x = v
    return this
  }

  /** Wind Y velocity (m/s). Positive = clouds drift north. */
  get windY(): number {
    return this._windY
  }
  setWindY(v: number): this {
    this._windY = v
    this.cloudsEffect.localWeatherVelocity.y = v
    return this
  }

  /** Set wind as a 2D vector (m/s). */
  setWind(x: number, y: number): this {
    this._windX = x
    this._windY = y
    this.cloudsEffect.localWeatherVelocity.set(x, y)
    return this
  }

  /** Cloud layer offset X (world units). Directly sets localWeatherOffset.x. */
  get offsetX(): number {
    return this._offsetX
  }
  setOffsetX(v: number): this {
    this._offsetX = v
    this.cloudsEffect.localWeatherOffset.x = v
    return this
  }

  /** Cloud layer offset Y (world units). Directly sets localWeatherOffset.y. */
  get offsetY(): number {
    return this._offsetY
  }
  setOffsetY(v: number): this {
    this._offsetY = v
    this.cloudsEffect.localWeatherOffset.y = v
    return this
  }

  /** Set cloud layer offset as a 2D vector. */
  setOffset(x: number, y: number): this {
    this._offsetX = x
    this._offsetY = y
    this.cloudsEffect.localWeatherOffset.set(x, y)
    return this
  }

  // --- atmosphere ---

  /** Set sun disc angular radius (radians). Updates shader uniform immediately. */
  setSunAngularRadius(radians: number): this {
    this.atmosphereParams.sunAngularRadius = radians
    const u = this.aerialPerspective.uniforms.get('ATMOSPHERE')
    if (u?.value) u.value.sun_angular_radius = radians
    return this
  }

  /**
   * Regenerate atmosphere LUTs (needed after changing AtmosphereParameters for
   * full physical accuracy — e.g. after setSunAngularRadius).
   */
  async regenerateLuts(onStatus?: (msg: string) => void): Promise<void> {
    onStatus?.('Regenerating atmosphere LUTs...')
    await this.generator.update()
    this._applyGeneratorTextures()
    this._syncAtmosphereUniforms()
    onStatus?.('Ready')
  }

  // --- texture ---

  /** Set local weather texture repeat (scalar applied to both axes). */
  setLocalWeatherRepeat(v: number): this {
    this.cloudsEffect.localWeatherRepeat.setScalar(v)
    return this
  }

  /** Set shape texture repeat (scalar). */
  setShapeRepeat(v: number): this {
    this.cloudsEffect.shapeRepeat.setScalar(v)
    return this
  }

  setShapeOffsetX(v: number): this {
    this.cloudsEffect.shapeOffset.x = v
    return this
  }
  setShapeOffsetY(v: number): this {
    this.cloudsEffect.shapeOffset.y = v
    return this
  }
  setShapeOffsetZ(v: number): this {
    this.cloudsEffect.shapeOffset.z = v
    return this
  }

  /** Set shape detail texture repeat (scalar). */
  setShapeDetailRepeat(v: number): this {
    this.cloudsEffect.shapeDetailRepeat.setScalar(v)
    return this
  }

  setShapeDetailOffsetX(v: number): this {
    this.cloudsEffect.shapeDetailOffset.x = v
    return this
  }
  setShapeDetailOffsetY(v: number): this {
    this.cloudsEffect.shapeDetailOffset.y = v
    return this
  }
  setShapeDetailOffsetZ(v: number): this {
    this.cloudsEffect.shapeDetailOffset.z = v
    return this
  }

  /** Set turbulence texture repeat (scalar applied to both axes). */
  setTurbulenceRepeat(v: number): this {
    this.cloudsEffect.turbulenceRepeat.setScalar(v)
    return this
  }

  /** Set turbulence displacement magnitude. */
  setTurbulenceDisplacement(v: number): this {
    this.cloudsEffect.turbulenceDisplacement = v
    return this
  }

  // ---------------------------------------------------------------------------
  // GUI binding
  // ---------------------------------------------------------------------------

  /**
   * Attach a lil-gui panel. Sub-folders are created for each functional module.
   *
   * @param gui An already-created GUI instance.
   * @param onStatus Optional status-message callback (used for "Regenerating…"
   *   etc.)
   */
  initGui(gui: GUI, onStatus?: (msg: string) => void): void {
    const status = onStatus ?? (() => {})

    // ── Clouds ─────────────────────────────────────────────────────────────
    const cloudsFolder = gui.addFolder('Clouds')
    const cloudsProxy = {
      qualityPreset: this.cloudsEffect.qualityPreset as string,
      coverage: this.cloudsEffect.coverage,
      animate: this._animate
    }
    if (this.log) {
      console.table(cloudsProxy)
    }
    cloudsFolder
      .add(cloudsProxy, 'qualityPreset', ['low', 'medium', 'high', 'ultra'])
      .onChange((v: string) => this.setQualityPreset(v as QualityPreset))
    cloudsFolder
      .add(cloudsProxy, 'coverage', 0, 1, 0.01)
      .onChange((v: number) => this.setCoverage(v))
    cloudsFolder
      .add(cloudsProxy, 'animate')
      .onChange((v: boolean) => this.setAnimate(v))

    // ── Rendering ──────────────────────────────────────────────────────────
    const renderFolder = gui.addFolder('Rendering')
    const renderProxy = {
      resolutionScale: this.cloudsEffect.resolutionScale,
      temporalUpscale: this.cloudsEffect.temporalUpscale,
      lightShafts: this._lightShafts
    }
    renderFolder
      .add(renderProxy, 'resolutionScale', [0.5, 0.75, 1])
      .onChange((v: number) => {
        this.cloudsEffect.resolutionScale = v
      })
    renderFolder.add(renderProxy, 'temporalUpscale').onChange((v: boolean) => {
      this.cloudsEffect.temporalUpscale = v
    })
    renderFolder
      .add(renderProxy, 'lightShafts')
      .onChange((v: boolean) => this.setLightShafts(v))
    renderFolder.add(this.cloudsEffect, 'shapeDetail')
    renderFolder.add(this.cloudsEffect, 'turbulence')
    renderFolder.add(this.cloudsEffect, 'haze')

    // ── Scattering ─────────────────────────────────────────────────────────
    const scatterFolder = gui.addFolder('Scattering')
    scatterFolder.add(this.cloudsEffect, 'scatteringCoefficient', 0, 5, 0.01)
    scatterFolder.add(this.cloudsEffect, 'absorptionCoefficient', 0, 5, 0.01)
    scatterFolder.add(this.cloudsEffect, 'scatterAnisotropy1', 0, 1, 0.01)
    scatterFolder.add(this.cloudsEffect, 'scatterAnisotropy2', -1, 0, 0.01)
    scatterFolder.add(this.cloudsEffect, 'scatterAnisotropyMix', 0, 1, 0.01)
    scatterFolder.add(this.cloudsEffect, 'skyLightScale', 0, 5, 0.01)
    scatterFolder.add(this.cloudsEffect, 'groundBounceScale', 0, 10, 0.01)
    scatterFolder.add(this.cloudsEffect, 'powderScale', 0, 1, 0.01)
    scatterFolder.add(this.cloudsEffect, 'powderExponent', 1, 1000, 1)

    // ── Weather & Shape ────────────────────────────────────────────────────
    const weatherFolder = gui.addFolder('Weather & Shape')
    weatherFolder
      .add(this.cloudsEffect.localWeatherRepeat, 'x', 1, 200, 1)
      .name('localWeatherRepeat')
      .onChange((v: number) => this.setLocalWeatherRepeat(v))
    // Note: cloud offset is controlled in the Wind folder

    const shapeRepeatProxy = { value: this.cloudsEffect.shapeRepeat.x * 1e4 }
    weatherFolder
      .add(shapeRepeatProxy, 'value', 1, 10, 0.1)
      .name('shapeRepeat (×10⁴)')
      .onChange((v: number) => this.setShapeRepeat(v * 1e-4))
    weatherFolder
      .add(this.cloudsEffect.shapeOffset, 'x', 0, 1, 0.01)
      .name('shapeOffset.x')
      .onChange((v: number) => this.setShapeOffsetX(v))
    weatherFolder
      .add(this.cloudsEffect.shapeOffset, 'y', 0, 1, 0.01)
      .name('shapeOffset.y')
      .onChange((v: number) => this.setShapeOffsetY(v))
    weatherFolder
      .add(this.cloudsEffect.shapeOffset, 'z', 0, 1, 0.01)
      .name('shapeOffset.z')
      .onChange((v: number) => this.setShapeOffsetZ(v))

    const detailRepeatProxy = {
      value: this.cloudsEffect.shapeDetailRepeat.x * 1e3
    }
    weatherFolder
      .add(detailRepeatProxy, 'value', 1, 10, 0.1)
      .name('shapeDetailRepeat (×10³)')
      .onChange((v: number) => this.setShapeDetailRepeat(v * 1e-3))
    weatherFolder
      .add(this.cloudsEffect.shapeDetailOffset, 'x', 0, 1, 0.01)
      .name('shapeDetailOffset.x')
      .onChange((v: number) => this.setShapeDetailOffsetX(v))
    weatherFolder
      .add(this.cloudsEffect.shapeDetailOffset, 'y', 0, 1, 0.01)
      .name('shapeDetailOffset.y')
      .onChange((v: number) => this.setShapeDetailOffsetY(v))
    weatherFolder
      .add(this.cloudsEffect.shapeDetailOffset, 'z', 0, 1, 0.01)
      .name('shapeDetailOffset.z')
      .onChange((v: number) => this.setShapeDetailOffsetZ(v))

    weatherFolder
      .add(this.cloudsEffect.turbulenceRepeat, 'x', 1, 50, 1)
      .name('turbulenceRepeat')
      .onChange((v: number) => this.setTurbulenceRepeat(v))
    weatherFolder
      .add(this.cloudsEffect, 'turbulenceDisplacement', 1, 1000, 1)
      .onChange((v: number) => this.setTurbulenceDisplacement(v))

    // ── Wind ──────────────────────────────────────────────────────
    const windFolder = gui.addFolder('Wind')

    const windProxy = { windX: this._windX, windY: this._windY }
    windFolder
      .add(windProxy, 'windX', -0.1, 0.1, 0.001)
      .name('wind X (m/s)') // 单位待定
      .onChange((v: number) => this.setWindX(v))
    windFolder
      .add(windProxy, 'windY', -0.1, 0.1, 0.001)
      .name('wind Y (m/s)')
      .onChange((v: number) => this.setWindY(v))

    const offsetProxy = { offsetX: this._offsetX, offsetY: this._offsetY }
    windFolder
      .add(offsetProxy, 'offsetX', -50_000, 50_000, 100)
      .name('offset X')
      .onChange((v: number) => this.setOffsetX(v))
    windFolder
      .add(offsetProxy, 'offsetY', -50_000, 50_000, 100)
      .name('offset Y')
      .onChange((v: number) => this.setOffsetY(v))

    // ── Cloud Layer ─────────────────────────────────────────────────────────
    const layerFolder = gui.addFolder('Cloud Layer')
    const layerProxy = {
      altitude: this._baseAltitude,
      thickness: this._baseThickness
    }
    layerFolder
      .add(layerProxy, 'altitude', 0, 10000, 10)
      .onChange((v: number) => this.setAltitude(v))
    layerFolder
      .add(layerProxy, 'thickness', 0, 4000, 10)
      .onChange((v: number) => {
        if (this._baseThickness < 1e-6) return
        this.setThicknessScale(v / this._baseThickness)
      })
    layerFolder
      .add(
        {
          reset: () => {
            this.resetLayers()
            layerProxy.altitude = this._baseAltitude
            layerProxy.thickness = this._baseThickness
          }
        },
        'reset'
      )
      .name('Reset Layers')

    // ── Shadow Maps ─────────────────────────────────────────────────────────
    const shadowFolder = gui.addFolder('Cascaded Shadow Maps')
    shadowFolder.add(this.cloudsEffect.shadow, 'cascadeCount', 1, 4, 1)
    const mapSizeProxy = { mapSize: this.cloudsEffect.shadow.mapSize.x }
    shadowFolder
      .add(mapSizeProxy, 'mapSize', [256, 512, 1024])
      .onChange((v: number) => {
        this.cloudsEffect.shadow.mapSize = new Vector2(v, v)
      })
    shadowFolder.add(this.cloudsEffect.shadow, 'splitMode', [
      'practical',
      'uniform',
      'logarithmic'
    ])
    shadowFolder.add(this.cloudsEffect.shadow, 'splitLambda', 0, 1, 0.01)
    const maxFarProxy = { maxFar: this.cloudsEffect.shadow.maxFar ?? 100_000 }
    shadowFolder
      .add(maxFarProxy, 'maxFar', 5000, 1_000_000, 1000)
      .onChange((v: number) => {
        this.cloudsEffect.shadow.maxFar = v
      })

    // ── Atmosphere ─────────────────────────────────────────────────────────
    const atmoFolder = gui.addFolder('Atmosphere')
    const atmoProxy = {
      sunAngularRadius: this.atmosphereParams.sunAngularRadius * 1000
    }
    atmoFolder
      .add(atmoProxy, 'sunAngularRadius', 1, 20, 0.5)
      .name('sun disc size (×0.001 rad)')
      .onChange((v: number) => this.setSunAngularRadius(v * 0.001))
    atmoFolder
      .add({ apply: () => this.regenerateLuts(status) }, 'apply')
      .name('Apply & Regenerate LUTs')

    // ── Time ───────────────────────────────────────────────────────────────
    const timeFolder = gui.addFolder('Time')
    const timeProxy = { hoursOffset: 0 }
    timeFolder
      .add(timeProxy, 'hoursOffset', -12, 12, 0.1)
      .name('hours offset')
      .onChange((v: number) => {
        this._timeOffsetMs = v * 3_600_000
      })

    // ── Export ─────────────────────────────────────────────────────────────
    gui
      .add({ export: () => this.printParams() }, 'export')
      .name('Export Params to Console')
  }

  /**
   * Snapshot all current parameters as a `WeatherSystemOptions` object suitable
   * for copy-pasting back into the constructor.
   */
  getParams(): WeatherSystemOptions {
    return {
      clouds: {
        coverage: this.cloudsEffect.coverage,
        qualityPreset: this.cloudsEffect.qualityPreset,
        animate: this._animate
      },
      rendering: {
        resolutionScale: this.cloudsEffect.resolutionScale,
        temporalUpscale: this.cloudsEffect.temporalUpscale,
        lightShafts: this._lightShafts,
        shapeDetail: this.cloudsEffect.shapeDetail,
        turbulence: this.cloudsEffect.turbulence,
        haze: this.cloudsEffect.haze
      },
      scattering: {
        scatteringCoefficient: this.cloudsEffect.scatteringCoefficient,
        absorptionCoefficient: this.cloudsEffect.absorptionCoefficient,
        scatterAnisotropy1: this.cloudsEffect.scatterAnisotropy1,
        scatterAnisotropy2: this.cloudsEffect.scatterAnisotropy2,
        scatterAnisotropyMix: this.cloudsEffect.scatterAnisotropyMix,
        skyLightScale: this.cloudsEffect.skyLightScale,
        groundBounceScale: this.cloudsEffect.groundBounceScale,
        powderScale: this.cloudsEffect.powderScale,
        powderExponent: this.cloudsEffect.powderExponent
      },
      layer: {
        altitude: this._baseAltitude,
        thicknessScale:
          this._initialBaseThickness > 0
            ? this._baseThickness / this._initialBaseThickness
            : 1
      },
      shadow: {
        cascadeCount: this.cloudsEffect.shadow.cascadeCount,
        mapSize: this.cloudsEffect.shadow.mapSize.x,
        splitMode: this.cloudsEffect.shadow.splitMode as
          | 'practical'
          | 'uniform'
          | 'logarithmic',
        splitLambda: this.cloudsEffect.shadow.splitLambda,
        maxFar: this.cloudsEffect.shadow.maxFar ?? 100_000
      },
      atmosphere: {
        sunAngularRadius: this.atmosphereParams.sunAngularRadius
      },
      wind: {
        windX: this._windX,
        windY: this._windY,
        offsetX: this._offsetX,
        offsetY: this._offsetY
      },
      texture: {
        localWeatherRepeat: this.cloudsEffect.localWeatherRepeat.x,
        shapeRepeat: this.cloudsEffect.shapeRepeat.x,
        shapeOffsetX: this.cloudsEffect.shapeOffset.x,
        shapeOffsetY: this.cloudsEffect.shapeOffset.y,
        shapeOffsetZ: this.cloudsEffect.shapeOffset.z,
        shapeDetailRepeat: this.cloudsEffect.shapeDetailRepeat.x,
        shapeDetailOffsetX: this.cloudsEffect.shapeDetailOffset.x,
        shapeDetailOffsetY: this.cloudsEffect.shapeDetailOffset.y,
        shapeDetailOffsetZ: this.cloudsEffect.shapeDetailOffset.z,
        turbulenceRepeat: this.cloudsEffect.turbulenceRepeat.x,
        turbulenceDisplacement: this.cloudsEffect.turbulenceDisplacement
      }
    }
  }

  /**
   * Print all current params to the browser console as a JS object literal.
   * Copy-paste the output directly into the WeatherSystem constructor.
   */
  printParams(): void {
    const params = this.getParams()
    console.log(
      '%c// ---- WeatherSystem Initialization Params (copy-paste into constructor) ----',
      'font-weight: bold; color: #4fc3f7'
    )
    // Use a custom replacer to format nicely as JS (not JSON — no quotes on keys)
    console.log(JSON.stringify(params, null, 2))
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private _applyGeneratorTextures(): void {
    const t = this.generator.textures
    Object.assign(this.aerialPerspective, t)
    this.cloudsEffect.irradianceTexture = t.irradianceTexture ?? null
    this.cloudsEffect.scatteringTexture = t.scatteringTexture ?? null
    this.cloudsEffect.transmittanceTexture = t.transmittanceTexture ?? null
    this.cloudsEffect.singleMieScatteringTexture =
      t.singleMieScatteringTexture ?? null
    this.cloudsEffect.higherOrderScatteringTexture =
      t.higherOrderScatteringTexture ?? null
  }

  private _syncAtmosphereUniforms(): void {
    const u = this.aerialPerspective.uniforms.get('ATMOSPHERE')
    if (u?.value) Object.assign(u.value, this.atmosphereParams.toUniform())
    const sunLum = this.aerialPerspective.uniforms.get(
      'SUN_SPECTRAL_RADIANCE_TO_LUMINANCE'
    )
    if (sunLum)
      sunLum.value = this.atmosphereParams.sunRadianceToRelativeLuminance
    const skyLum = this.aerialPerspective.uniforms.get(
      'SKY_SPECTRAL_RADIANCE_TO_LUMINANCE'
    )
    if (skyLum)
      skyLum.value = this.atmosphereParams.skyRadianceToRelativeLuminance
  }

  // ---------------------------------------------------------------------------
  // Dispose
  // ---------------------------------------------------------------------------

  dispose(): void {
    this.cloudsEffect.dispose()
    this.aerialPerspective.dispose()
    this.normalPass.dispose()
    this.localWeather.dispose?.()
    this.shape.dispose?.()
    this.shapeDetail.dispose?.()
    this.turbulence.dispose?.()
  }
}
