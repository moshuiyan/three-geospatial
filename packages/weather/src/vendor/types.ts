// Vendor: types from @takram/three-geospatial/core

import type { Uniform } from 'three'

export type { Uniform }

export type UniformMap = Record<string, Uniform>

export type AnyFloatType = 1015 | 1016 // HalfFloatType | FloatType

// reinterpretType: cast an object to a different type for accessing properties
export function reinterpretType<T>(value: unknown): asserts value is T {}
