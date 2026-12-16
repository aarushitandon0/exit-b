// Post-processing pipeline (pmndrs postprocessing): SMAA, subtle bloom,
// chromatic aberration, split-tone grade, ACES tone mapping, vignette, film
// grain; N8AO ambient occlusion on High only. Low quality renders straight to
// the canvas with no post-processing. All values live in LOOK.post.

import * as THREE from 'three'
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  SMAAEffect,
  BloomEffect,
  VignetteEffect,
  NoiseEffect,
  ChromaticAberrationEffect,
  ToneMappingEffect,
  ToneMappingMode,
  Effect,
  BlendFunction,
} from 'postprocessing'
import { N8AOPostPass } from 'n8ao'
import { LOOK } from './constants.js'

// Mild grade: warm highlights, cool shadows, a little contrast and saturation.
const GRADE_FRAGMENT = /* glsl */ `
uniform vec3 warmHighlights;
uniform vec3 coolShadows;
uniform float contrast;
uniform float saturation;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float w = smoothstep(0.0, 0.85, l);
  vec3 tint = mix(coolShadows, warmHighlights, w);
  c *= tint;
  c = (c - 0.5) * contrast + 0.5;
  float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l2), c, saturation);
  outputColor = vec4(max(c, 0.0), inputColor.a);
}
`

// High-quality smoke: composite the half-res raymarched smoke volume over the
// scene. RGB is the accumulated in-scatter, A is how much scene light the smoke
// blocked (1 - transmittance), so this is a standard premultiplied "over".
const SMOKE_COMPOSITE_FRAGMENT = /* glsl */ `
uniform sampler2D smokeTexture;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec4 s = texture2D(smokeTexture, uv);
  float keep = 1.0 - clamp(s.a, 0.0, 1.0);
  outputColor = vec4(s.rgb + inputColor.rgb * keep, inputColor.a);
}
`

function createSmokeCompositeEffect(volumeTexture) {
  return new Effect('SmokeCompositeEffect', SMOKE_COMPOSITE_FRAGMENT, {
    blendFunction: BlendFunction.NORMAL,
    uniforms: new Map([['smokeTexture', new THREE.Uniform(volumeTexture)]]),
  })
}

function createGradeEffect() {
  const G = LOOK.post.grade
  return new Effect('ColorGradeEffect', GRADE_FRAGMENT, {
    blendFunction: BlendFunction.NORMAL,
    uniforms: new Map([
      ['warmHighlights', new THREE.Uniform(new THREE.Vector3(...G.warmHighlights))],
      ['coolShadows', new THREE.Uniform(new THREE.Vector3(...G.coolShadows))],
      ['contrast', new THREE.Uniform(G.contrast)],
      ['saturation', new THREE.Uniform(G.saturation)],
    ]),
  })
}

/**
 * Build the composer for a quality preset ('high' | 'medium').
 * `smoke.volumeTexture` (High only) is the half-res raymarched smoke target;
 * when present it is composited first, before bloom and the grade.
 * Returns { render, setSize, dispose, composer }.
 */
export function createPost(renderer, scene, camera, quality, smoke = null) {
  const P = LOOK.post
  const preset = P.presets[quality] ?? P.presets.medium

  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType })
  composer.addPass(new RenderPass(scene, camera))

  if (preset.ao) {
    const ao = new N8AOPostPass(scene, camera, 1, 1)
    ao.configuration.aoRadius = P.ao.radius
    ao.configuration.distanceFalloff = P.ao.distanceFalloff
    ao.configuration.intensity = P.ao.intensity
    ao.configuration.color = new THREE.Color(P.ao.color)
    ao.configuration.halfRes = P.ao.halfRes
    ao.configuration.aoSamples = P.ao.aoSamples
    ao.configuration.denoiseSamples = P.ao.denoiseSamples
    ao.configuration.denoiseRadius = P.ao.denoiseRadius
    composer.addPass(ao)
  }

  const effects = []
  if (quality === 'high' && smoke?.volumeTexture) {
    effects.push(createSmokeCompositeEffect(smoke.volumeTexture))
  }
  if (preset.smaa) effects.push(new SMAAEffect())
  if (preset.bloom) {
    effects.push(
      new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: P.bloom.luminanceThreshold,
        luminanceSmoothing: P.bloom.luminanceSmoothing,
        intensity: P.bloom.intensity,
        radius: P.bloom.radius,
      }),
    )
  }

  effects.push(createGradeEffect())
  effects.push(new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }))
  if (preset.vignette) {
    effects.push(new VignetteEffect({ darkness: P.vignette.darkness, offset: P.vignette.offset }))
  }
  if (preset.grain) {
    const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: true })
    grain.blendMode.opacity.value = P.grain.opacity
    effects.push(grain)
  }
  composer.addPass(new EffectPass(camera, ...effects))

  return {
    composer,
    render() {
      composer.render()
    },
    setSize(w, h) {
      composer.setSize(w, h)
    },
    dispose() {
      composer.dispose()
    },
  }
}
