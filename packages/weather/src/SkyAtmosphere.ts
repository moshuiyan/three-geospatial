import {
  BackSide,
  Color,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Uniform,
  Vector3,
  type Camera
} from 'three'

const vertexShader = /* glsl */ `
varying vec3 vWorldDirection;

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldDirection = normalize(worldPosition.xyz - cameraPosition);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const fragmentShader = /* glsl */ `
precision highp float;

uniform vec3 sunDirection;
uniform vec3 rayleighColor;
uniform vec3 mieColor;
uniform vec3 groundColor;
uniform float exposure;
uniform float rayleighStrength;
uniform float mieStrength;
uniform float mieAnisotropy;
uniform float horizonFade;

varying vec3 vWorldDirection;

const float PI = 3.141592653589793;

float rayleighPhase(float cosTheta) {
  return 3.0 / (16.0 * PI) * (1.0 + cosTheta * cosTheta);
}

float henyeyGreensteinPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 1e-3), 1.5));
}

void main() {
  vec3 viewDirection = normalize(vWorldDirection);
  float altitude = clamp(viewDirection.y, -0.08, 1.0);
  float horizon = pow(1.0 - max(altitude, 0.0), horizonFade);
  float opticalDepth = exp(-max(altitude, 0.0) * 4.0);
  float cosTheta = dot(viewDirection, normalize(sunDirection));
  float sunAmount = max(cosTheta, 0.0);

  vec3 rayleigh = rayleighColor * rayleighPhase(cosTheta) * rayleighStrength * (0.3 + opticalDepth);
  vec3 mie = mieColor * henyeyGreensteinPhase(cosTheta, mieAnisotropy) * mieStrength * pow(sunAmount, 0.25);
  vec3 horizonGlow = mix(rayleighColor * 0.35, mieColor, pow(sunAmount, 4.0)) * horizon * opticalDepth;
  vec3 sky = rayleigh + mie + horizonGlow;
  sky = mix(groundColor, sky, smoothstep(-0.04, 0.08, altitude));
  sky = vec3(1.0) - exp(-sky * exposure);
  gl_FragColor = vec4(sky, 1.0);
}
`

export interface SkyAtmosphereParameters {
  radius?: number
  sunDirection?: Vector3
  rayleighColor?: Color | string | number
  mieColor?: Color | string | number
  groundColor?: Color | string | number
  exposure?: number
  rayleighStrength?: number
  mieStrength?: number
  mieAnisotropy?: number
  horizonFade?: number
}

export class SkyAtmosphere extends Mesh<SphereGeometry, ShaderMaterial> {
  readonly sunDirection = new Vector3(0.25, 0.8, 0.55).normalize()

  constructor({
    radius = 1,
    sunDirection,
    rayleighColor = 0x87bfff,
    mieColor = 0xffd2a1,
    groundColor = 0x05070a,
    exposure = 8,
    rayleighStrength = 4,
    mieStrength = 0.9,
    mieAnisotropy = 0.78,
    horizonFade = 2.5
  }: SkyAtmosphereParameters = {}) {
    const uniforms = {
      sunDirection: new Uniform(new Vector3()),
      rayleighColor: new Uniform(new Color(rayleighColor)),
      mieColor: new Uniform(new Color(mieColor)),
      groundColor: new Uniform(new Color(groundColor)),
      exposure: new Uniform(exposure),
      rayleighStrength: new Uniform(rayleighStrength),
      mieStrength: new Uniform(mieStrength),
      mieAnisotropy: new Uniform(mieAnisotropy),
      horizonFade: new Uniform(horizonFade)
    }
    super(
      new SphereGeometry(radius, 64, 32),
      new ShaderMaterial({
        name: 'SkyAtmosphereMaterial',
        uniforms,
        vertexShader,
        fragmentShader,
        side: BackSide,
        depthWrite: false,
        depthTest: false
      })
    )
    this.frustumCulled = false
    this.renderOrder = -1000
    if (sunDirection != null) {
      this.sunDirection.copy(sunDirection).normalize()
    }
    this.updateUniforms()
  }

  updateUniforms(): void {
    this.material.uniforms.sunDirection.value
      .copy(this.sunDirection)
      .normalize()
  }

  updateForCamera(camera: Camera): void {
    this.position.copy(camera.position)
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}
