/**
 * Main.ts — Demo entry point
 *
 * Thin scaffold: renderer, camera, scene, controls, resize. All
 * cloud/atmosphere logic is handled by WeatherSystem.
 */

import GUI from 'lil-gui'
import {
  BoxGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  TorusKnotGeometry,
  WebGLRenderer
} from 'three'
import { MapControls } from 'three/addons/controls/MapControls.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

import { Ellipsoid, Geodetic, radians } from '../src/vendor'
import { math } from '../src/vendor/shaders'
import { saveCanvasAsImg } from './utils'
import { WeatherSystem } from './WeatherSystem'

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------
const statusEl = document.getElementById('status')!
function setStatus(msg: string) {
  statusEl.textContent = msg
  if (msg === 'Ready') {
    setTimeout(() => {
      statusEl.style.opacity = '0'
    }, 2000)
  }
}

// ---------------------------------------------------------------------------
// Renderer & Camera
// ---------------------------------------------------------------------------
const renderer = new WebGLRenderer({
  depth: true,
  logarithmicDepthBuffer: true,
  antialias: false
})
renderer.setPixelRatio(window.devicePixelRatio)
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.toneMapping = NoToneMapping
renderer.toneMappingExposure = 10
document.body.appendChild(renderer.domElement)

const camera = new PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  10,
  1e6
)

// Northern Norway, midnight sun
const referenceDate = new Date('2000-06-01T10:00:00Z')
const geodetic = new Geodetic(radians(120.01), radians(30.01), 1)
geodetic.toECEF(camera.position)
geodetic.set(radians(120.0), radians(30.0), 0)
const position = geodetic.toECEF()
const up = Ellipsoid.WGS84.getSurfaceNormal(position)

camera.up.copy(up)

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
const scene = new Scene()

const group = new Group()
Ellipsoid.WGS84.getEastNorthUpFrame(position).decompose(
  group.position,
  group.quaternion,
  group.scale
)
scene.add(group)

// Torus knot for lighting reference
const torusKnot = new Mesh(
  new TorusKnotGeometry(100, 6, 256, 32),
  new MeshBasicMaterial({ color: 0xcccccc })
)

const cube = new Mesh(
  new BoxGeometry(100, 100, 100),
  new MeshPhysicalMaterial({ metalness: 1, roughness: 0.3 })
)
// 现在z轴是上方向了
cube.position.set(100, 50, 100)
torusKnot.position.set(-50, -200, 100)
group.add(torusKnot, cube)

// Ground plane for cloud shadow visualization
const ground = new Mesh(
  new PlaneGeometry(60000, 60000),
  new MeshBasicMaterial({ color: 0xaa8888 })
)
ground.position.z = 0
group.add(ground)

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------
const controls = new MapControls(camera, renderer.domElement)
controls.listenToKeyEvents(window)
controls.enableDamping = true
controls.minDistance = 10
controls.target.copy(position)
controls.maxPolarAngle = Math.PI * 0.4

// ---------------------------------------------------------------------------
// WeatherSystem
// ---------------------------------------------------------------------------
const weather = new WeatherSystem(camera, renderer, scene, {
  clouds: {
    coverage: 0.31,
    qualityPreset: 'ultra',
    animate: true
  },
  rendering: {
    lightShafts: true,
    shapeDetail: false,
    resolutionScale: 1
  },
  shadow: {
    maxFar: 100_000,
    mapSize: 1024
  },
  wind: {
    windX: 0.002,
    windY: 0,
    offsetX: 0,
    offsetY: 0
  },
  layer: { altitude: 1500, thicknessScale: 1.2 } // custom cloud altitude
  // atmosphere: { sunAngularRadius: 0.01 },           // larger sun disc
})

// ---- GUI ----
const gui = new GUI({ title: 'Weather Controls', width: 340 })
gui.domElement.style.position = 'absolute'
gui.domElement.style.top = '0'
gui.domElement.style.right = '1px'
document.body.appendChild(gui.domElement)

weather.log = true
weather.initGui(gui, setStatus)
const guiConfig = {
  needShot: false,
  shot() {
    guiConfig.needShot = true
  }
}
gui.add(guiConfig, 'shot')

// ---- Init (precompute LUTs) ----
weather.init(setStatus).catch(err => {
  setStatus(`Init error: ${err.message}`)
  console.error(err)
})

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------
renderer.setAnimationLoop(() => {
  const timestamp = +referenceDate + weather.timeOffsetMs

  weather.update(timestamp)
  controls.update()
  weather.render()
  if (guiConfig.needShot) {
    saveCanvasAsImg(renderer.domElement, 'volume clouds' + Date.now())
    guiConfig.needShot = false
  }
})

// ---------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
  weather.composer.setSize(window.innerWidth, window.innerHeight)
})
