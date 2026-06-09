import { Uniform } from 'three';
export type { Uniform };
export type UniformMap = Record<string, Uniform>;
export type AnyFloatType = 1015 | 1016;
export declare function reinterpretType<T>(value: unknown): asserts value is T;
