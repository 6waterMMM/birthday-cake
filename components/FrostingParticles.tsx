import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../store';
import { AppState } from '../types';

const COUNT = 4000;

// Shaders
const vertexShader = `
  uniform float uTime;
  uniform float uMix; // 0 = Scattered, 1 = Assembled
  uniform float uPixelRatio;

  attribute vec3 aTargetPos;
  attribute float aSize;
  
  varying vec3 vPos;
  varying float vAlpha;

  // Pseudo-random function
  float random(vec2 st) {
    return fract(sin(dot(st.xy, vec2(12.9898,78.233))) * 43758.5453123);
  }

  void main() {
    // Interpolate position
    vec3 pos = mix(position, aTargetPos, uMix);

    // Breathing/Jitter effect
    // Stronger in scattered mode, subtle in assembled mode
    float breathingStrength = mix(0.1, 0.02, uMix);
    float offset = random(position.xy) * 10.0; // Random phase
    pos.x += sin(uTime * 2.0 + offset) * breathingStrength;
    pos.y += cos(uTime * 1.5 + offset) * breathingStrength;
    pos.z += sin(uTime * 2.2 + offset) * breathingStrength;

    vPos = pos;
    
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Size attenuation
    gl_PointSize = aSize * uPixelRatio * (15.0 / -mvPosition.z);
    
    // Fade out slightly when scattered to avoid clutter
    vAlpha = mix(0.6, 1.0, uMix);
  }
`;

const fragmentShader = `
  varying float vAlpha;

  void main() {
    // Circular particle
    vec2 coord = gl_PointCoord - vec2(0.5);
    float dist = length(coord);
    
    if (dist > 0.5) discard;

    // Radial Gradient: White Core -> Gold Edge -> Transparent
    // 0.0 (Center) -> 0.5 (Edge)
    
    // Normalize dist to 0.0 - 1.0 (edge)
    float radial = dist * 2.0; 
    
    // Core (Creamy White) to Edge (Gold)
    vec3 colorCore = vec3(1.0, 0.98, 0.94); // Ivory/Cream
    vec3 colorEdge = vec3(1.0, 0.84, 0.0); // Gold
    
    // Non-linear mixing for a glowing core
    float strength = 1.0 - radial;
    strength = pow(strength, 2.0); // Sharpen the core
    
    vec3 finalColor = mix(colorEdge, colorCore, strength);
    
    // Add extra brightness/bloom factor
    finalColor += vec3(0.2, 0.1, 0.0) * (1.0 - radial);

    gl_FragColor = vec4(finalColor, vAlpha * strength);
  }
`;

export const FrostingParticles: React.FC = () => {
  const { currentState } = useStore();
  const materialRef = useRef<THREE.ShaderMaterial>(null);

  // Generate Geometry
  const { positions, targetPositions, sizes } = useMemo(() => {
    const pos = new Float32Array(COUNT * 3);
    const target = new Float32Array(COUNT * 3);
    const sz = new Float32Array(COUNT);

    for (let i = 0; i < COUNT; i++) {
      const i3 = i * 3;

      // 1. Initial / Scattered Position (Cloud)
      const rScatter = 12 * Math.cbrt(Math.random());
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      
      pos[i3] = rScatter * Math.sin(phi) * Math.cos(theta);
      pos[i3 + 1] = rScatter * Math.sin(phi) * Math.sin(theta);
      pos[i3 + 2] = rScatter * Math.cos(phi);

      // 2. Target / Assembled Position (Cake Shape)
      // Top Tier: Radius ~1.8, Y: 1 to 2.5
      // Bottom Tier: Radius ~2.8, Y: -1 to 1
      const isTop = Math.random() > 0.65; // Bottom is bigger
      
      let rCake, yCake;
      const angle = Math.random() * Math.PI * 2;

      if (isTop) {
        // Bias radius to edge for "frosting" look, but fill volume too
        // sqrt(random) gives uniform disk distribution
        rCake = Math.sqrt(Math.random()) * 1.8; 
        yCake = 1 + Math.random() * 1.5;
      } else {
        rCake = Math.sqrt(Math.random()) * 2.8;
        yCake = -1 + Math.random() * 2.0;
      }

      target[i3] = Math.cos(angle) * rCake;
      target[i3 + 1] = yCake;
      target[i3 + 2] = Math.sin(angle) * rCake;

      // 3. Random Size
      sz[i] = Math.random() * 1.5 + 0.5;
    }

    return {
      positions: pos,
      targetPositions: target,
      sizes: sz
    };
  }, []);

  useFrame(({ clock, gl }) => {
    if (!materialRef.current) return;

    // Uniform Updates
    materialRef.current.uniforms.uTime.value = clock.getElapsedTime();
    materialRef.current.uniforms.uPixelRatio.value = gl.getPixelRatio();

    // Smooth Mix Transition
    // Assembled = 1.0, Others = 0.0
    const targetMix = currentState === AppState.ASSEMBLED ? 1.0 : 0.0;
    
    // Lerp logic
    const currentMix = materialRef.current.uniforms.uMix.value;
    materialRef.current.uniforms.uMix.value = THREE.MathUtils.lerp(currentMix, targetMix, 0.05);
  });

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={COUNT}
          array={positions}
          itemSize={3}
        />
        <bufferAttribute
          attach="attributes-aTargetPos"
          count={COUNT}
          array={targetPositions}
          itemSize={3}
        />
        <bufferAttribute
          attach="attributes-aSize"
          count={COUNT}
          array={sizes}
          itemSize={1}
        />
      </bufferGeometry>
      <shaderMaterial
        ref={materialRef}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={{
          uTime: { value: 0 },
          uMix: { value: 0 }, // Starts at 0 (Scattered) usually, or sync with initial state
          uPixelRatio: { value: 1 }
        }}
      />
    </points>
  );
};
