import * as THREE from 'three';
import { QUALITY } from './quality';

/**
 * Ombres douces : nettes au contact, de plus en plus floues quand l'objet qui les projette est haut.
 * On regarde d'abord si l'ombre tient encore plus près de la lumière. Si oui, l'objet est loin et le bord s'élargit.
 */
const SOFT = /* glsl */ `
        vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
        float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
        float gap = 0.0;
        vec2 look = 6.0 * texelSize;
        for ( int i = 0; i < 4; i ++ ) {
          vec2 at = shadowCoord.xy + vogelDiskSample( i, 4, phi ) * look;
          gap += 0.25 * ( 1.0 - texture( shadowMap, vec3( at, shadowCoord.z - 0.010 ) ) );
          gap += 0.45 * ( 1.0 - texture( shadowMap, vec3( at, shadowCoord.z - 0.035 ) ) );
        }
        vec2 radius = ( shadowRadius + 2.6 * gap ) * texelSize;
        shadow = 0.0;
        for ( int i = 0; i < 9; i ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 9, phi ) * radius, shadowCoord.z ) );
        shadow /= 9.0;
      }`;

if (!QUALITY.simple) {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const from = chunk.indexOf('vec2 texelSize', chunk.indexOf('float getShadow( sampler2DShadow'));
  const last = ') * 0.2;';
  const to = chunk.indexOf('}', chunk.indexOf(last, from) + last.length) + 1;
  // Une autre version de Three.js pourrait changer ce passage : on garde alors ses ombres.
  if (from > 0 && to > from) THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, from) + SOFT.trim() + chunk.slice(to);
}
