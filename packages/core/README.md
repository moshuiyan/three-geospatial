# @takram/three-geospatial

[![npm version](https://img.shields.io/npm/v/@takram/three-geospatial.svg?style=flat-square)](https://www.npmjs.com/package/@takram/three-geospatial) [![Storybook](https://img.shields.io/badge/-Storybook-FF4785?style=flat-square&logo=storybook&logoColor=white)](https://takram-design-engineering.github.io/three-geospatial/?path=/story/atmosphere-atmosphere--basic)

Provides fundamental functions for rendering GIS data in Three.js, with optional R3F (React Three Fiber) helpers exposed from the `@takram/three-geospatial/r3f` subpath.

This library is currently under active development, and its API may change without maintaining backward compatibility.

It is part of a project to prototype the rendering aspect of a Web GIS engine. For more details on the background and current status of this project, please refer to the [main README](/README.md).

**For WebGPU / TSL usage, see [the separate documentation](WEBGPU.md)**

## Installation

```sh
npm install @takram/three-geospatial three
pnpm add @takram/three-geospatial three
yarn add @takram/three-geospatial three
```

React and `@react-three/fiber` are optional peer dependencies. Install them only if you import from `@takram/three-geospatial/r3f`; the core entry point (`@takram/three-geospatial`) and shader helpers (`@takram/three-geospatial/shaders`) do not require React.

## License

[MIT](LICENSE), except where indicated otherwise.
