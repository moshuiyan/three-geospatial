# @takram/three-weather

A pure Three.js weather system extracted for non-React applications. It provides dynamic sky / atmospheric scattering, procedural local weather textures, volumetric cloud shells, sun lighting, and sprite-based lens flare without React, R3F, `postprocessing`, or any `@takram/*` runtime dependency.

## Installation

```sh
npm install @takram/three-weather three
pnpm add @takram/three-weather three
yarn add @takram/three-weather three
```

## Usage

```ts
import { WeatherSystem } from '@takram/three-weather'

const weather = new WeatherSystem()
scene.add(weather)

function animate(deltaTime: number) {
  weather.update(deltaTime, camera)
  renderer.render(scene, camera)
}
```

The package has a single peer dependency: `three`.
