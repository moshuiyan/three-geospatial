import {
  BackSide,
  Color,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  Uniform,
  Vector2,
  Vector3,
  type Camera
} from 'three'

import { LocalWeatherTexture } from './LocalWeatherTexture'

const vertexShader = /* glsl */ `
varying vec3 vWorldPosition;
varying vec3 vLocalPosition;

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPosition = worldPosition.xyz;
  vLocalPosition = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const fragmentShader = /* glsl */ `
precision highp float;

uniform sampler2D localWeatherTexture;
uniform vec3 sunDirection;
uniform vec3 cloudColor;
uniform vec3 shadowColor;
uniform vec2 windOffset;
uniform float coverage;
uniform float density;
uniform float softness;
uniform float speedScale;
uniform float altitudeFade;

varying vec3 vWorldPosition;
varying vec3 vLocalPosition;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = mix(
    mix(mix(hash(i + vec3(0.0, 0.0, 0.0)), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z
  );
  return n;
}

float fbm(vec3 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 5; ++i) {
    value += noise(p) * amplitude;
    p *= 2.03;
    amplitude *= 0.5;
  }
  return value;
}

vec2 sphereUv(vec3 direction) {
  direction = normalize(direction);
  return vec2(atan(direction.z, direction.x) / 6.28318530718 + 0.5, asin(direction.y) / 3.14159265359 + 0.5);
}

void main() {
  vec3 direction = normalize(vLocalPosition);
  vec2 uv = sphereUv(direction) + windOffset;
  vec4 weather = texture2D(localWeatherTexture, fract(uv));
  float localCoverage = clamp(weather.r * coverage, 0.0, 1.0);
  float shape = fbm(direction * 8.0 + vec3(windOffset * speedScale, 0.0));
  float detail = fbm(direction * 34.0 + vec3(windOffset.yx * speedScale, 1.7));
  float cloud = smoothstep(1.0 - localCoverage, 1.0 - localCoverage + softness, shape + detail * 0.25);
  float horizon = smoothstep(-0.08, altitudeFade, direction.y);
  float light = clamp(dot(direction, normalize(sunDirection)) * 0.5 + 0.5, 0.0, 1.0);
  vec3 color = mix(shadowColor, cloudColor, 0.35 + light * 0.65);
  float alpha = cloud * density * horizon;
  gl_FragColor = vec4(color, alpha);
}
`

export interface VolumetricCloudsParameters {
  radius?: number
  texture?: Texture
  sunDirection?: Vector3
  cloudColor?: Color | string | number
  shadowColor?: Color | string | number
  coverage?: number
  density?: number
  softness?: number
  altitudeFade?: number
  wind?: Vector2
}

export class VolumetricClouds extends Mesh<SphereGeometry, ShaderMaterial> {
  readonly wind = new Vector2(0.003, 0.001)
  readonly windOffset = new Vector2()
  readonly sunDirection = new Vector3(0.25, 0.8, 0.55).normalize()
  readonly localWeatherTexture: Texture

  constructor({
    radius = 0.98,
    texture = new LocalWeatherTexture(),
    sunDirection,
    cloudColor = 0xffffff,
    shadowColor = 0x7c8797,
    coverage = 1,
    density = 0.55,
    softness = 0.24,
    altitudeFade = 0.05,
    wind
  }: VolumetricCloudsParameters = {}) {
    const uniforms = {
      localWeatherTexture: new Uniform(texture),
      sunDirection: new Uniform(new Vector3()),
      cloudColor: new Uniform(new Color(cloudColor)),
      shadowColor: new Uniform(new Color(shadowColor)),
      windOffset: new Uniform(new Vector2()),
      coverage: new Uniform(coverage),
      density: new Uniform(density),
      softness: new Uniform(softness),
      speedScale: new Uniform(500),
      altitudeFade: new Uniform(altitudeFade)
    }
    super(
      new SphereGeometry(radius, 96, 48),
      new ShaderMaterial({
        name: 'VolumetricCloudsMaterial',
        uniforms,
        vertexShader,
        fragmentShader,
        side: BackSide,
        transparent: true,
        depthWrite: false
      })
    )
    this.localWeatherTexture = texture
    this.frustumCulled = false
    this.renderOrder = -900
    if (sunDirection != null) {
      this.sunDirection.copy(sunDirection).normalize()
    }
    if (wind != null) {
      this.wind.copy(wind)
    }
    this.updateUniforms()
  }

  update(deltaTime: number, camera?: Camera): void {
    this.windOffset.addScaledVector(this.wind, deltaTime)
    if (camera != null) {
      this.position.copy(camera.position)
    }
    this.updateUniforms()
  }

  updateUniforms(): void {
    this.material.uniforms.sunDirection.value
      .copy(this.sunDirection)
      .normalize()
    this.material.uniforms.windOffset.value.copy(this.windOffset)
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}
