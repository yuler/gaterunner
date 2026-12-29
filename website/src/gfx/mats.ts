import { Color, MeshStandardMaterial } from "three";
import { NOISE } from "./glsl.ts";
import { patchMaterial } from "./patch.ts";

export interface TrackUniforms {
  /** 里程（对 1024 取模，避免 float32 精度问题）。 */
  uDist: { value: number };
  uSpeed: { value: number };
  uLaneW: { value: number };
  uLanes: { value: number };
}

/**
 * 跑道材质：MeshStandardMaterial + 注入的程序化表面。
 * - 噪声颗粒和水洼按“里程坐标”计算，跑道分段怎么复用都不会接缝；
 * - 水洼处降低粗糙度、压暗底色，靠 PMREM 环境图反射出天空；
 * - 车道虚线和边缘线写进自发光，亮度略高，Bloom 会带出一点光晕。
 */
export function createTrackMaterial(lanes: number, laneW: number) {
  const uniforms: TrackUniforms = {
    uDist: { value: 0 },
    uSpeed: { value: 0 },
    uLaneW: { value: laneW },
    uLanes: { value: lanes },
  };
  const mat = new MeshStandardMaterial({
    color: new Color(0.55, 0.5, 0.78),
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 1.0,
  });
  patchMaterial(mat, {
    key: "track-v1",
    uniforms: uniforms as unknown as Record<string, { value: unknown }>,
    vertexHead: "varying vec2 vTrackXZ;",
    vertex: {
      project_vertex: /* glsl */ `
        vec4 grWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          grWorld = instanceMatrix * grWorld;
        #endif
        grWorld = modelMatrix * grWorld;
        vTrackXZ = grWorld.xz;
      `,
    },
    fragmentHead: /* glsl */ `
      varying vec2 vTrackXZ;
      uniform float uDist;
      uniform float uSpeed;
      uniform float uLaneW;
      uniform float uLanes;
      ${NOISE}
    `,
    fragment: {
      color_fragment: /* glsl */ `
        // 里程坐标：世界 z 越往前（负）里程越大。
        vec2 tp = vec2(vTrackXZ.x, uDist - vTrackXZ.y);
        float grain = gr_fbm(tp * vec2(0.9, 0.9 / (1.0 + uSpeed * 0.04)));
        diffuseColor.rgb *= 0.82 + 0.36 * grain;
        float puddle = smoothstep(0.56, 0.64, gr_fbm(tp * 0.09 + 7.3));
        diffuseColor.rgb *= mix(1.0, 0.42, puddle);

        float halfW = uLaneW * uLanes * 0.5;
        float lanePos = (vTrackXZ.x + halfW) / uLaneW;
        float toLine = abs(fract(lanePos + 0.5) - 0.5) * uLaneW;
        float dash = step(0.45, fract(tp.y / 5.0));
        float inner = step(abs(vTrackXZ.x), halfW - 0.3);
        float laneLine = (1.0 - smoothstep(0.05, 0.09, toLine)) * dash * inner;
        float edgeLine = 1.0 - smoothstep(0.06, 0.14, abs(abs(vTrackXZ.x) - halfW + 0.15));
      `,
      roughnessmap_fragment: /* glsl */ `
        roughnessFactor = mix(roughnessFactor, 0.05, puddle);
      `,
      emissivemap_fragment: /* glsl */ `
        totalEmissiveRadiance += vec3(0.55, 0.75, 1.6) * (laneLine * 0.9 + edgeLine * 1.8);
      `,
    },
  });
  return { mat, uniforms };
}
