import {
  AdditiveBlending,
  Color,
  DataTexture,
  Object3D,
  RGBAFormat,
  Sprite,
  SpriteMaterial,
  Texture,
  UnsignedByteType,
  Vector3,
  type Camera
} from 'three'

export interface LensFlareParameters {
  texture?: Texture
  color?: Color | string | number
  size?: number
  ghosts?: readonly number[]
  ghostSize?: number
  ghostColor?: Color | string | number
  sunDistance?: number
}

function createRadialTexture(size = 64): DataTexture {
  const data = new Uint8Array(size * size * 4)
  const center = (size - 1) / 2
  for (let y = 0; y < size; ++y) {
    for (let x = 0; x < size; ++x) {
      const dx = (x - center) / center
      const dy = (y - center) / center
      const distance = Math.sqrt(dx * dx + dy * dy)
      const glow = Math.max(0, 1 - distance)
      const alpha = Math.pow(glow, 2.5)
      const i = (y * size + x) * 4
      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
      data[i + 3] = Math.round(alpha * 255)
    }
  }
  const texture = new DataTexture(
    data,
    size,
    size,
    RGBAFormat,
    UnsignedByteType
  )
  texture.needsUpdate = true
  return texture
}

export class LensFlare extends Object3D {
  readonly sunDirection = new Vector3(0.25, 0.8, 0.55).normalize()
  readonly texture: Texture
  readonly sprites: Sprite[] = []
  sunDistance: number

  constructor({
    texture = createRadialTexture(),
    color = 0xfff2cf,
    size = 0.12,
    ghosts = [-0.55, -0.25, 0.35, 0.62],
    ghostSize = 0.045,
    ghostColor = 0x8fb7ff,
    sunDistance = 1000
  }: LensFlareParameters = {}) {
    super()
    this.name = 'LensFlare'
    this.texture = texture
    this.sunDistance = sunDistance

    const sunSprite = new Sprite(
      new SpriteMaterial({
        map: texture,
        color: new Color(color),
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        depthTest: false
      })
    )
    sunSprite.scale.setScalar(size * sunDistance)
    this.add(sunSprite)
    this.sprites.push(sunSprite)

    ghosts.forEach((offset, index) => {
      const sprite = new Sprite(
        new SpriteMaterial({
          map: texture,
          color: new Color(ghostColor).lerp(
            new Color(color),
            index / Math.max(ghosts.length - 1, 1)
          ),
          transparent: true,
          opacity: 0.45,
          blending: AdditiveBlending,
          depthWrite: false,
          depthTest: false
        })
      )
      sprite.userData['flareOffset'] = offset
      sprite.scale.setScalar(ghostSize * sunDistance * (1 + index * 0.25))
      this.add(sprite)
      this.sprites.push(sprite)
    })
  }

  update(camera: Camera): void {
    const sunPosition = new Vector3()
      .copy(camera.position)
      .addScaledVector(this.sunDirection, this.sunDistance)
    const viewCenter = new Vector3()
      .copy(camera.position)
      .addScaledVector(
        camera.getWorldDirection(new Vector3()),
        this.sunDistance
      )
    const toCenter = new Vector3().subVectors(viewCenter, sunPosition)
    this.sprites.forEach(sprite => {
      const offset =
        typeof sprite.userData['flareOffset'] === 'number'
          ? sprite.userData['flareOffset']
          : 0
      sprite.position.copy(sunPosition).addScaledVector(toCenter, offset)
    })
  }

  dispose(): void {
    this.sprites.forEach(sprite => {
      sprite.material.dispose()
    })
    this.texture.dispose()
  }
}
