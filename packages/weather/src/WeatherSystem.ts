import {
  Color,
  DirectionalLight,
  Group,
  Vector2,
  Vector3,
  type Camera,
  type Scene
} from 'three'

import { LensFlare, type LensFlareParameters } from './LensFlare'
import { SkyAtmosphere, type SkyAtmosphereParameters } from './SkyAtmosphere'
import {
  VolumetricClouds,
  type VolumetricCloudsParameters
} from './VolumetricClouds'

export interface WeatherSystemParameters {
  sky?: SkyAtmosphereParameters | false
  clouds?: VolumetricCloudsParameters | false
  lensFlare?: LensFlareParameters | false
  sunDirection?: Vector3
  sunColor?: Color | string | number
  sunIntensity?: number
  wind?: Vector2
}

export class WeatherSystem extends Group {
  readonly sky?: SkyAtmosphere
  readonly clouds?: VolumetricClouds
  readonly lensFlare?: LensFlare
  readonly sunLight: DirectionalLight
  readonly sunDirection = new Vector3(0.25, 0.8, 0.55).normalize()

  constructor({
    sky = {},
    clouds = {},
    lensFlare = {},
    sunDirection,
    sunColor = 0xffffff,
    sunIntensity = 3,
    wind
  }: WeatherSystemParameters = {}) {
    super()
    this.name = 'WeatherSystem'
    if (sunDirection != null) {
      this.sunDirection.copy(sunDirection).normalize()
    }

    this.sunLight = new DirectionalLight(new Color(sunColor), sunIntensity)
    this.sunLight.name = 'WeatherSunLight'
    this.sunLight.position.copy(this.sunDirection)
    this.add(this.sunLight)

    if (sky !== false) {
      this.sky = new SkyAtmosphere({ ...sky, sunDirection: this.sunDirection })
      this.add(this.sky)
    }
    if (clouds !== false) {
      this.clouds = new VolumetricClouds({
        ...clouds,
        sunDirection: this.sunDirection,
        wind: clouds.wind ?? wind
      })
      this.add(this.clouds)
    }
    if (lensFlare !== false) {
      this.lensFlare = new LensFlare(lensFlare)
      this.lensFlare.sunDirection.copy(this.sunDirection)
      this.add(this.lensFlare)
    }
  }

  attachTo(scene: Scene): this {
    scene.add(this)
    return this
  }

  setSunDirection(direction: Vector3): void {
    this.sunDirection.copy(direction).normalize()
    this.sunLight.position.copy(this.sunDirection)
    this.sky?.sunDirection.copy(this.sunDirection)
    this.clouds?.sunDirection.copy(this.sunDirection)
    this.lensFlare?.sunDirection.copy(this.sunDirection)
    this.sky?.updateUniforms()
    this.clouds?.updateUniforms()
  }

  update(deltaTime: number, camera: Camera): void {
    this.sky?.updateForCamera(camera)
    this.clouds?.update(deltaTime, camera)
    this.lensFlare?.update(camera)
  }

  dispose(): void {
    this.sky?.dispose()
    this.clouds?.dispose()
    this.lensFlare?.dispose()
  }
}
