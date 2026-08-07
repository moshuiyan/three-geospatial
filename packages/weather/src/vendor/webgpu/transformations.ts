// Vendored from @takram/three-geospatial/src/webgpu/transformations.ts
import {
  cos,
  int,
  logarithmicDepthToViewZ,
  orthographicDepthToViewZ,
  perspectiveDepthToViewZ,
  PI,
  PI2,
  sin,
  sub,
  vec3,
  vec4,
  viewZToLogarithmicDepth,
  viewZToPerspectiveDepth
} from 'three/tsl'

import type { Node } from './node'

export interface DepthOptions {
  perspective?: boolean
  logarithmic?: boolean
}

export const depthToViewZ = (
  depth: Node<'float'>,
  near: Node<'float'>,
  far: Node<'float'>,
  { perspective = true, logarithmic = false }: DepthOptions = {}
): Node<'float'> => {
  return logarithmic
    ? logarithmicDepthToViewZ(depth, near, far)
    : perspective
      ? perspectiveDepthToViewZ(depth, near, far)
      : orthographicDepthToViewZ(depth, near, far)
}

export const logarithmicToPerspectiveDepth = (
  depth: Node<'float'>,
  near: Node<'float'>,
  far: Node<'float'>
): Node<'float'> => {
  const viewZ = logarithmicDepthToViewZ(depth, near, far)
  return viewZToPerspectiveDepth(viewZ, near, far)
}

export const perspectiveToLogarithmicDepth = (
  depth: Node<'float'>,
  near: Node<'float'>,
  far: Node<'float'>
): Node<'float'> => {
  const viewZ = perspectiveDepthToViewZ(depth, near, far)
  return viewZToLogarithmicDepth(viewZ, near, far)
}

export const screenToPositionView = (
  uv: Node<'vec2'>,
  depth: Node<'float'>,
  viewZ: Node<'float'>,
  projectionMatrix: Node<'mat4'>,
  inverseProjectionMatrix: Node<'mat4'>
): Node<'vec3'> => {
  const scale = projectionMatrix.element(int(2)).element(int(3))
  const offset = projectionMatrix.element(int(3)).element(int(3))
  const clip = vec4(vec3(uv.flipY(), depth).mul(2).sub(1), 1)
  const ndc = clip.mul(viewZ.mul(scale).add(offset))
  return inverseProjectionMatrix.mul(ndc).xyz
}

export const equirectToDirectionWorld = (uv: Node<'vec2'>): Node<'vec3'> => {
  const lambda = sub(0.5, uv.x).mul(PI2)
  const phi = sub(uv.y, 0.5).mul(PI)
  const cosPhi = cos(phi)
  return vec3(cosPhi.mul(cos(lambda)), sin(phi), cosPhi.mul(sin(lambda)))
}
