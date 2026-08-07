// Vendor: types from @takram/three-geospatial/core

import type { FloatType, HalfFloatType, Uniform } from 'three'

export type { Uniform }

/** Typed Map-like accessor for postprocessing Effect uniforms */
export type UniformMap<T> = Omit<Map<string, Uniform>, 'get'> & {
  get: <K extends keyof T>(key: K) => T[K]
  set: <K extends keyof T>(key: K, value: T[K]) => void
}

export type AnyFloatType = typeof FloatType | typeof HalfFloatType

// reinterpretType: cast an object to a different type for accessing properties
export function reinterpretType<T>(value: unknown): asserts value is T {}
