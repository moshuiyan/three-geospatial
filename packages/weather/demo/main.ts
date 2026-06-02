import GUI from 'lil-gui'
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
  Group,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  NoColorSpace,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  RedFormat,
  RepeatWrapping,
  Scene,
  TorusKnotGeometry,
  Vector2,
  Vector3,
  WebGLRenderer
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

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
import { Ellipsoid, Geodetic, radians } from '../src/vendor'

// ---- STBN dummy ----
function createSTBNDummy(): Data3DTexture {
  const W = 128,
    H = 128,
    D = 64
  const data = new Uint8Array(W * H * D)
  for (let i = 0; i < data.length; i++)
    data[i] = Math.floor(Math.random() * 256)
  const texture = new Data3DTexture(data, W, H, D)
  texture.format = RedFormat
  texture.minFilter = NearestFilter
  texture.magFilter = NearestFilter
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping
  texture.colorSpace = NoColorSpace
  texture.needsUpdate = true
  return texture
}

// ---- Globals ----
const statusEl = document.getElementById('status')!
function setStatus(msg: string) {
  statusEl.textContent = msg
}

const container = document.body
const aspect = window.innerWidth / window.innerHeight
const camera = new PerspectiveCamera(75, aspect, 10, 1e6)

// Northern Norway, midnight sun
const referenceDate = new Date('2000-06-01T10:00:00Z')
const geodetic = new Geodetic(0, radians(67), 1000)
const position = geodetic.toECEF()
const up = Ellipsoid.WGS84.getSurfaceNormal(position)
camera.position.copy(position)
camera.up.copy(up)

const renderer = new WebGLRenderer({
  depth: true,
  logarithmicDepthBuffer: true,
  antialias: false
})
renderer.setPixelRatio(window.devicePixelRatio)
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.toneMapping = NoToneMapping
renderer.toneMappingExposure = 10
container.appendChild(renderer.domElement)

const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
controls.screenSpacePanning = false
controls.minDistance = 1e3
controls.target.copy(position)

const scene = new Scene()

// ---- Scene objects (MeshBasicMaterial — lighting is post-process) ----
const group = new Group()
Ellipsoid.WGS84.getEastNorthUpFrame(position).decompose(
  group.position,
  group.quaternion,
  group.scale
)
scene.add(group)

const torusKnot = new Mesh(
  new TorusKnotGeometry(200, 60, 256, 64),
  new MeshBasicMaterial({ color: 0xcccccc })
)
group.add(torusKnot)

// Ground plane (to receive synthetic cloud shadows via post-process)
const groundSize = 60000
const ground = new Mesh(
  new PlaneGeometry(groundSize, groundSize),
  new MeshBasicMaterial({ color: 0x888888 })
)
ground.position.z = -400
group.add(ground)

// ---- Procedural cloud textures ----
const localWeather = new LocalWeather()
const shape = new CloudShape()
const shapeDetail = new CloudShapeDetail()
const turbulence = new Turbulence()

// ---- CloudsEffect ----
const cloudsEffect = new CloudsEffect(
  camera,
  undefined,
  AtmosphereParameters.DEFAULT
)
const stbn = createSTBNDummy()
cloudsEffect.stbnTexture = stbn
cloudsEffect.localWeatherTexture = localWeather
cloudsEffect.shapeTexture = shape
cloudsEffect.shapeDetailTexture = shapeDetail
cloudsEffect.turbulenceTexture = turbulence
cloudsEffect.skipRendering = false
cloudsEffect.correctAltitude = true
cloudsEffect.coverage = 0.4
cloudsEffect.qualityPreset = 'high'
cloudsEffect.lightShafts = true
// Restrict shadow far to 100km (storybook uses shadow-maxFar=1e5).
// Without this, far=camera.far=1e6m and uniform/practical splits span
// 250km+ per cascade, dissolving shadow detail into noise.
cloudsEffect.shadow.maxFar = 100000

// Cloud drift velocity starts at zero — adjust via "drift speed" slider.
// Non-zero shapeVelocity.x creates visible vertical banding by scrolling
// the noise texture horizontally, which looks unnatural.

// ---- AerialPerspective ----
const aerialPerspective = new AerialPerspectiveEffect(camera, { sky: true })
aerialPerspective.sunLight = true
aerialPerspective.skyLight = true
aerialPerspective.stbnTexture = stbn // dithering noise (vanilla demo sets both)

// ---- NormalPass (required for post-process lighting) ----
const normalPass = new NormalPass(scene, camera)
aerialPerspective.normalBuffer = normalPass.texture

// ---- Post-process pipeline ----
// Order: scene → normals → clouds+aerialPerspective(sky+lighting+shadow) → tone mapping
const composer = new EffectComposer(renderer, {
  frameBufferType: HalfFloatType
})
composer.addPass(new RenderPass(scene, camera))
composer.addPass(normalPass)
composer.addPass(new EffectPass(camera, cloudsEffect, aerialPerspective))
composer.addPass(
  new EffectPass(camera, new ToneMappingEffect({ mode: ToneMappingMode.AGX }))
)

// ---- Atmosphere precomputation ----
setStatus('Precomputing atmosphere LUTs…')
const generator = new PrecomputedTexturesGenerator(renderer)

const textures = generator.textures
Object.assign(aerialPerspective, textures)
cloudsEffect.irradianceTexture = textures.irradianceTexture ?? null
cloudsEffect.scatteringTexture = textures.scatteringTexture ?? null
cloudsEffect.transmittanceTexture = textures.transmittanceTexture ?? null
cloudsEffect.singleMieScatteringTexture =
  textures.singleMieScatteringTexture ?? null
cloudsEffect.higherOrderScatteringTexture =
  textures.higherOrderScatteringTexture ?? null

// ---- Cloud shadow chain: CloudsEffect → AerialPerspectiveEffect ----
// CloudsEffect computes cloud shadow maps via ShadowPass, then fires 'change'
// events with atmosphereShadow / atmosphereShadowLength data. We must pass
// these into AerialPerspectiveEffect so it composites shadows over the scene.
cloudsEffect.events.addEventListener(
  'change',
  (event: CloudsEffectChangeEvent) => {
    switch (event.property) {
      case 'atmosphereOverlay':
        aerialPerspective.overlay = cloudsEffect.atmosphereOverlay
        break
      case 'atmosphereShadow':
        aerialPerspective.shadow = cloudsEffect.atmosphereShadow
        break
      case 'atmosphereShadowLength':
        aerialPerspective.shadowLength = cloudsEffect.atmosphereShadowLength
        break
    }
  }
)

// ---- Generate textures, then start render loop ----
generator
  .update()
  .then(() => {
    setStatus('Generating cloud textures…')
    localWeather.needsRender = true
    shape.needsRender = true
    shapeDetail.needsRender = true
    turbulence.needsRender = true

    setStatus('Ready')
    setTimeout(() => {
      statusEl.style.opacity = '0'
    }, 2000)
  })
  .catch(err => {
    setStatus(`LUT error: ${err.message}`)
    console.error(err)
  })

// ---- Control panel (lil-gui) ----
// Matches useCloudsControls.ts from storybook — see storybook/src/clouds/helpers/
const gui = new GUI({ title: 'Weather Controls', width: 340 })
gui.domElement.style.position = 'absolute'
gui.domElement.style.top = '10px'
gui.domElement.style.right = '10px'
document.body.appendChild(gui.domElement)

let timeOffset = 0 // hours offset from reference date

// Helper: re-apply lightShafts after changes (qualityPreset may override it)
const reapply = () => {
  cloudsEffect.lightShafts = renderParams.lightShafts
}

// --- Clouds (useCloudsControls main section) ---
const cloudsFolder = gui.addFolder('Clouds')
const cloudsParams = {
  qualityPreset: 'high' as string,
  coverage: 0.4,
  animate: true,
}
cloudsFolder
  .add(cloudsParams, 'qualityPreset', ['low', 'medium', 'high', 'ultra'])
  .onChange((v: string) => {
    cloudsEffect.qualityPreset = v as any
    reapply()
  })
cloudsFolder
  .add(cloudsParams, 'coverage', 0, 1, 0.01)
  .onChange((v: number) => { cloudsEffect.coverage = v })
cloudsFolder.add(cloudsParams, 'animate')

// --- Rendering (useRenderingControls) ---
const renderFolder = gui.addFolder('Rendering')
const renderParams = {
  resolutionScale: cloudsEffect.resolutionScale,
  temporalUpscale: cloudsEffect.temporalUpscale,
  lightShafts: true,
}
renderFolder
  .add(renderParams, 'resolutionScale', [0.5, 0.75, 1])
  .onChange((v: number) => { cloudsEffect.resolutionScale = v })
renderFolder
  .add(renderParams, 'temporalUpscale')
  .onChange((v: boolean) => { cloudsEffect.temporalUpscale = v })
renderFolder
  .add(renderParams, 'lightShafts')
  .onChange((v: boolean) => { cloudsEffect.lightShafts = v })
renderFolder.add(cloudsEffect, 'shapeDetail')
renderFolder.add(cloudsEffect, 'turbulence')
renderFolder.add(cloudsEffect, 'haze')

// --- Scattering (useScatteringControls) ---
const scatterFolder = gui.addFolder('Scattering')
scatterFolder.add(cloudsEffect, 'scatteringCoefficient', 0, 5, 0.01)
scatterFolder.add(cloudsEffect, 'absorptionCoefficient', 0, 5, 0.01)
scatterFolder.add(cloudsEffect, 'scatterAnisotropy1', 0, 1, 0.01)
scatterFolder.add(cloudsEffect, 'scatterAnisotropy2', -1, 0, 0.01)
scatterFolder.add(cloudsEffect, 'scatterAnisotropyMix', 0, 1, 0.01)
scatterFolder.add(cloudsEffect, 'skyLightScale', 0, 5, 0.01)
scatterFolder.add(cloudsEffect, 'groundBounceScale', 0, 10, 0.01)
scatterFolder.add(cloudsEffect, 'powderScale', 0, 1, 0.01)
scatterFolder.add(cloudsEffect, 'powderExponent', 1, 1000, 1)

// --- Weather & Shape (useWeatherAndShapeControls) ---
const weatherFolder = gui.addFolder('Weather & Shape')
weatherFolder
  .add(cloudsEffect.localWeatherRepeat, 'x', 1, 200, 1)
  .name('localWeatherRepeat')
  .onChange((v: number) => { cloudsEffect.localWeatherRepeat.setScalar(v) })
weatherFolder.add(cloudsEffect.localWeatherOffset, 'x', 0, 1, 0.01).name('weatherOffset.x')
weatherFolder.add(cloudsEffect.localWeatherOffset, 'y', 0, 1, 0.01).name('weatherOffset.y')

const shapeRepeatVal = { value: cloudsEffect.shapeRepeat.x * 1e4 }
weatherFolder
  .add(shapeRepeatVal, 'value', 1, 10, 0.1)
  .name('shapeRepeat (x10⁴)')
  .onChange((v: number) => { cloudsEffect.shapeRepeat.setScalar(v * 1e-4) })
weatherFolder.add(cloudsEffect.shapeOffset, 'x', 0, 1, 0.01).name('shapeOffset.x')
weatherFolder.add(cloudsEffect.shapeOffset, 'y', 0, 1, 0.01).name('shapeOffset.y')
weatherFolder.add(cloudsEffect.shapeOffset, 'z', 0, 1, 0.01).name('shapeOffset.z')

const shapeDetailRepeatVal = { value: cloudsEffect.shapeDetailRepeat.x * 1e3 }
weatherFolder
  .add(shapeDetailRepeatVal, 'value', 1, 10, 0.1)
  .name('shapeDetailRepeat (x10³)')
  .onChange((v: number) => { cloudsEffect.shapeDetailRepeat.setScalar(v * 1e-3) })
weatherFolder.add(cloudsEffect.shapeDetailOffset, 'x', 0, 1, 0.01).name('shapeDetailOffset.x')
weatherFolder.add(cloudsEffect.shapeDetailOffset, 'y', 0, 1, 0.01).name('shapeDetailOffset.y')
weatherFolder.add(cloudsEffect.shapeDetailOffset, 'z', 0, 1, 0.01).name('shapeDetailOffset.z')

weatherFolder
  .add(cloudsEffect.turbulenceRepeat, 'x', 1, 50, 1)
  .name('turbulenceRepeat')
  .onChange((v: number) => { cloudsEffect.turbulenceRepeat.setScalar(v) })
weatherFolder.add(cloudsEffect, 'turbulenceDisplacement', 1, 1000, 1)

// --- Cloud Motion ---
const motionParams = { speed: 0.0 }
weatherFolder
  .add(motionParams, 'speed', 0, 10, 0.1)
  .name('drift speed')
  .onChange((v: number) => {
    // Scale all velocity vectors by the speed multiplier.
    // Base velocities: localWeather (200, 100), shape (400, 0, 0), shapeDetail (200, 100, 50)
    cloudsEffect.localWeatherVelocity.set(200 * v, 100 * v)
    cloudsEffect.shapeVelocity.set(400 * v, 0, 0)
    cloudsEffect.shapeDetailVelocity.set(200 * v, 100 * v, 50 * v)
  })

// --- Cloud Layer (altitude & height for all 4 layers) ---
const layerFolder = gui.addFolder('Cloud Layer')
// Use a proxy object because lil-gui add(obj, 'prop') needs a plain value,
// and cloudLayers[i].altitude is a plain number property — works directly.
const layerProps = {
  altitude: cloudsEffect.cloudLayers[0].altitude,
  height: cloudsEffect.cloudLayers[0].height
}
layerFolder
  .add(layerProps, 'altitude', 0, 10000, 10)
  .name('altitude')
  .onChange((v: number) => {
    for (let i = 0; i < 4; i++) {
      cloudsEffect.cloudLayers[i].altitude = v
    }
  })
layerFolder
  .add(layerProps, 'height', 0, 4000, 10)
  .name('thickness')
  .onChange((v: number) => {
    for (let i = 0; i < 4; i++) {
      cloudsEffect.cloudLayers[i].height = v
    }
  })

// --- Cascaded Shadow Maps (useCascadedShadowMapsControls) ---
const shadowFolder = gui.addFolder('Cascaded Shadow Maps')
shadowFolder.add(cloudsEffect.shadow, 'cascadeCount', 1, 4, 1)
const mapSizeVal = { mapSize: cloudsEffect.shadow.mapSize.x }
shadowFolder
  .add(mapSizeVal, 'mapSize', [256, 512, 1024])
  .onChange((v: number) => { cloudsEffect.shadow.mapSize = new Vector2(v, v) })
shadowFolder.add(cloudsEffect.shadow, 'splitMode', ['practical', 'uniform', 'logarithmic'])
shadowFolder.add(cloudsEffect.shadow, 'splitLambda', 0, 1, 0.01)
const maxFarVal = { maxFar: cloudsEffect.shadow.maxFar ?? 100000 }
shadowFolder
  .add(maxFarVal, 'maxFar', 5000, 1000000, 1000)
  .onChange((v: number) => { cloudsEffect.shadow.maxFar = v })

// --- Time ---
const timeFolder = gui.addFolder('Time')
timeFolder
  .add({ timeOffset: 0 }, 'timeOffset', -12, 12, 0.1)
  .onChange((v: number) => { timeOffset = v })
  .name('hours offset')

// ---- Render loop ----
const sunDirection = new Vector3()
const moonDirection = new Vector3()
const worldToECEF = new Matrix4()

renderer.setAnimationLoop(_time => {
  const date = +referenceDate + timeOffset * 3600_000
  getSunDirectionECEF(date, sunDirection)
  getMoonDirectionECEF(date, moonDirection)

  aerialPerspective.sunDirection.copy(sunDirection)
  cloudsEffect.sunDirection.copy(sunDirection)

  worldToECEF.identity()
  cloudsEffect.worldToECEFMatrix.copy(worldToECEF)

  controls.update()
  composer.render()

  // Animate cloud textures
  if (cloudsParams.animate) {
    localWeather.needsRender = true
    shape.needsRender = true
    shapeDetail.needsRender = true
    turbulence.needsRender = true
  }
})

// ---- Resize ----
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
  composer.setSize(window.innerWidth, window.innerHeight)
})
