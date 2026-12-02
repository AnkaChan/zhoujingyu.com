// WebGPU 3D studio shaders:
// 1. Compute smooth area-weighted surface normals directly from GPU position buffer
// 2. 1024x1024 directional depth shadow pass (casts crisp ground shadow + self-shadowing)
// 3. PBR-inspired studio surface shader (GGX specular, hemisphere fill, rim light, 3x3 PCF shadows)
// 4. Architectural studio ground plane with soft radial vignette fade, metric grid, and PCF shadow

export const SURFACE_NORMALS_WGSL = /* wgsl */ `
struct NormParams {
    surfFaceCount: u32,
    surfVertexCount: u32,
    _pad0: u32,
    _pad1: u32,
};

@group(0) @binding(0) var<uniform> p: NormParams;
@group(0) @binding(1) var<storage, read> pos: array<f32>;           // [N * 3]
@group(0) @binding(2) var<storage, read> surfaceIds: array<u32>;    // [N_surf]
@group(0) @binding(3) var<storage, read> facesLocal: array<u32>;    // [F * 3]
@group(0) @binding(4) var<storage, read> vFaceRowPtr: array<u32>;   // [N_surf + 1]
@group(0) @binding(5) var<storage, read> vFaceIds: array<u32>;      // [F * 3]
@group(0) @binding(6) var<storage, read_write> faceNormals: array<f32>; // [F * 3]
@group(0) @binding(7) var<storage, read_write> renderVerts: array<f32>; // [N_surf * 6]: pos.xyz, normal.xyz

fn readP(gIdx: u32) -> vec3<f32> {
    let o = gIdx * 3u;
    return vec3<f32>(pos[o], pos[o + 1u], pos[o + 2u]);
}

@compute @workgroup_size(64)
fn compute_face_normals(@builtin(global_invocation_id) gid: vec3<u32>) {
    let f = gid.x;
    if (f >= p.surfFaceCount) {
        return;
    }
    let fo = f * 3u;
    let ga = surfaceIds[facesLocal[fo]];
    let gb = surfaceIds[facesLocal[fo + 1u]];
    let gc = surfaceIds[facesLocal[fo + 2u]];
    let a = readP(ga);
    let b = readP(gb);
    let c = readP(gc);
    let n = cross(b - a, c - a);
    faceNormals[fo] = n.x;
    faceNormals[fo + 1u] = n.y;
    faceNormals[fo + 2u] = n.z;
}

@compute @workgroup_size(64)
fn gather_vertex_normals(@builtin(global_invocation_id) gid: vec3<u32>) {
    let sv = gid.x;
    if (sv >= p.surfVertexCount) {
        return;
    }
    let gv = surfaceIds[sv];
    let pt = readP(gv);
    let begin = vFaceRowPtr[sv];
    let end = vFaceRowPtr[sv + 1u];
    var n = vec3<f32>(0.0);
    for (var k = begin; k < end; k = k + 1u) {
        let f = vFaceIds[k];
        let fo = f * 3u;
        n += vec3<f32>(faceNormals[fo], faceNormals[fo + 1u], faceNormals[fo + 2u]);
    }
    let len = length(n);
    if (len > 1.0e-12) {
        n = n / len;
    } else {
        n = vec3<f32>(0.0, 1.0, 0.0);
    }
    let vo = sv * 6u;
    renderVerts[vo] = pt.x;
    renderVerts[vo + 1u] = pt.y;
    renderVerts[vo + 2u] = pt.z;
    renderVerts[vo + 3u] = n.x;
    renderVerts[vo + 4u] = n.y;
    renderVerts[vo + 5u] = n.z;
}
`;

export const SCENE_RENDER_WGSL = /* wgsl */ `
struct RenderUniforms {
    viewProj: mat4x4<f32>,
    lightViewProj: mat4x4<f32>,
    cameraPos: vec4<f32>,
    lightDir: vec4<f32>,       // normalized direction toward light
    bgColor: vec4<f32>,        // linear RGB
    groundColor: vec4<f32>,    // linear RGB
    gridColor: vec4<f32>,      // linear RGB + alpha
    ballColor: vec4<f32>,      // linear RGB
    grabAnchor: vec4<f32>,     // xyz = grabbed vertex world pos, w = active (0 or 1)
    grabTarget: vec4<f32>,     // xyz = target world pos, w = themeDark (0 or 1)
    cloth: vec4<f32>,          // x: >0 grid width (cloth), <0 manipulation, 0 ball; y,z: sphere cos/sin; w: ground half-width
};

@group(0) @binding(0) var<uniform> r: RenderUniforms;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSampler: sampler_comparison;

fn oriented(v: vec3<f32>, instance: u32) -> vec3<f32> {
    if (instance != 1u) { return v; }
    return vec3<f32>(r.cloth.y * v.x + r.cloth.z * v.z, v.y, r.cloth.y * v.z - r.cloth.z * v.x);
}

// --- Shadow Pass ---
@vertex
fn shadow_vs(@location(0) pos: vec3<f32>, @builtin(instance_index) instance: u32) -> @builtin(position) vec4<f32> {
    return r.lightViewProj * vec4<f32>(oriented(pos, instance), 1.0);
}

// --- PCF Shadow Helper (3x3 tent filter; explicit LOD allows early-out outside shadow frustum) ---
fn sampleShadow(worldPos: vec3<f32>, bias: f32) -> f32 {
    let lc = r.lightViewProj * vec4<f32>(worldPos, 1.0);
    let ndc = lc.xyz / lc.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    let inBounds = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0 && ndc.z >= 0.0 && ndc.z <= 1.0;
    if (!inBounds) {
        return 1.0;
    }
    let texel = 1.0 / 1024.0;
    let depth = clamp(ndc.z - bias, 0.0, 1.0);
    var sum = 0.0;
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
        for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
            let off = vec2<f32>(f32(dx), f32(dy)) * texel * 1.4;
            let cuv = clamp(uv + off, vec2<f32>(0.0), vec2<f32>(1.0));
            sum += textureSampleCompareLevel(shadowMap, shadowSampler, cuv, depth);
        }
    }
    return sum / 9.0;
}

// --- Surface Pass ---
struct BallVSOut {
    @builtin(position) clipPos: vec4<f32>,
    @location(0) worldPos: vec3<f32>,
    @location(1) worldNormal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) @interpolate(flat) material: u32,
};

@vertex
fn ball_vs(@location(0) pos: vec3<f32>, @location(1) normal: vec3<f32>, @builtin(vertex_index) id: u32, @builtin(instance_index) instance: u32) -> BallVSOut {
    var out: BallVSOut;
    out.worldPos = oriented(pos, instance);
    out.clipPos = r.viewProj * vec4<f32>(out.worldPos, 1.0);
    out.worldNormal = oriented(normal, instance);
    out.uv = vec2<f32>(0.0);
    out.material = 0u;
    if (r.cloth.x > 0.0) {
        let n = u32(r.cloth.x);
        let local = id % (n * n);
        out.uv = vec2<f32>(f32(local % n), f32(local / n)) / f32(n - 1u);
        out.material = select(1u + id / (n * n), 4u, instance == 1u);
    } else if (r.cloth.x < 0.0) {
        // Manipulation: T-shirt (5) and tabletop work surface (6)
        out.material = select(5u, 6u, instance == 2u);
    }
    return out;
}

@fragment
fn ball_fs(in: BallVSOut, @builtin(front_facing) isFront: bool) -> @location(0) vec4<f32> {
    var N = normalize(in.worldNormal);
    if (!isFront) {
        N = -N;
    }
    let V = normalize(r.cameraPos.xyz - in.worldPos);
    let L = normalize(r.lightDir.xyz);
    let H = normalize(L + V);

    let NdotL = max(dot(N, L), 0.0);
    let NdotV = max(dot(N, V), 0.0);
    let NdotH = max(dot(N, H), 0.0);

    let wrapDiff = max((dot(N, L) + 0.18) / 1.18, 0.0);

    let shadow = sampleShadow(in.worldPos + N * 0.0025, 0.0012);
    let shadowFactor = mix(0.45, 1.0, shadow);

    let hemi = 0.5 + 0.5 * N.y;
    let skyCol = select(vec3<f32>(0.96, 0.97, 1.0), vec3<f32>(0.42, 0.46, 0.54), r.grabTarget.w > 0.5);
    let gndCol = select(vec3<f32>(0.48, 0.45, 0.42), vec3<f32>(0.18, 0.17, 0.18), r.grabTarget.w > 0.5);
    let ambient = mix(gndCol, skyCol, hemi) * 0.34;

    let L2 = normalize(vec3<f32>(-1.2, 0.9, -0.8));
    let fillDiff = max(dot(N, L2), 0.0) * 0.18;

    let roughness = 0.42;
    let a = roughness * roughness;
    let a2 = a * a;
    let denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
    let D = a2 / (3.14159265 * denom * denom + 1.0e-5);
    let F0 = 0.04;
    let fresnel = F0 + (1.0 - F0) * pow(1.0 - max(dot(H, V), 0.0), 5.0);
    let spec = min(D * fresnel * 0.22, 0.65) * NdotL * shadow;

    let rim = pow(1.0 - NdotV, 3.5) * 0.12 * (0.4 + 0.6 * hemi);
    let groundAO = mix(0.76, 1.0, smoothstep(0.0, 0.06, in.worldPos.y));

    var albedo = r.ballColor.rgb;
    let edge = min(in.uv, 1.0 - in.uv);
    let hem = min(edge.x, edge.y);
    let hemWidth = max(fwidth(hem), 0.0001);
    let weaveUV = in.uv * 9.0;
    let weaveWidth = max(fwidth(weaveUV), vec2<f32>(0.0001));
    if (in.material >= 1u && in.material <= 3u) {
        let dyes = array<vec3<f32>, 3>(
            vec3<f32>(0.45, 0.082, 0.032),
            vec3<f32>(0.86, 0.53, 0.19),
            vec3<f32>(0.035, 0.30, 0.33),
        );
        albedo = dyes[in.material - 1u];
        // Woven checks follow material coordinates, making shear over the sphere visible.
        let yarn = abs(fract(weaveUV + 0.5) - 0.5);
        let check = 1.0 - smoothstep(vec2<f32>(0.004), 0.004 + weaveWidth, yarn);
        albedo = mix(albedo, vec3<f32>(0.75, 0.71, 0.58), 0.20 * max(check.x, check.y));
        let line = 1.0 - smoothstep(0.002, 0.002 + hemWidth, abs(hem - 0.028));
        albedo = mix(albedo, vec3<f32>(0.91, 0.82, 0.64), line * 0.84);
    } else if (in.material == 4u) {
        let n = normalize(in.worldNormal);
        let local = vec3<f32>(r.cloth.y * n.x - r.cloth.z * n.z, n.y, r.cloth.z * n.x + r.cloth.y * n.z);
        // A single broad meridian and a colored registration mark reveal the rotation.
        let stripe = (1.0 - smoothstep(0.035, 0.055, abs(local.x))) * smoothstep(-0.02, 0.02, local.z);
        let mark = smoothstep(0.977, 0.983, dot(local, normalize(vec3<f32>(0.45, -0.44, 0.78))));
        albedo = mix(vec3<f32>(0.47, 0.55, 0.64), vec3<f32>(0.04, 0.067, 0.11), stripe);
        albedo = mix(albedo, vec3<f32>(0.70, 0.15, 0.038), mark);
    } else if (in.material == 5u) {
        albedo = vec3<f32>(0.038, 0.27, 0.32);
    } else if (in.material == 6u) {
        albedo = vec3<f32>(0.51, 0.37, 0.23);
    }
    var color = albedo * (ambient * groundAO + vec3<f32>(1.0, 0.98, 0.95) * wrapDiff * 0.88 * shadowFactor + vec3<f32>(0.85, 0.9, 1.0) * fillDiff);
    color += vec3<f32>(1.0, 0.97, 0.94) * spec + skyCol * rim * groundAO;

    // Gentle ACES-like filmic curve + sRGB encode
    color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    color = pow(clamp(color, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));
    return vec4<f32>(color, 1.0);
}

// --- Studio Ground Plane Pass ---
struct GroundVSOut {
    @builtin(position) clipPos: vec4<f32>,
    @location(0) worldPos: vec3<f32>,
};

@vertex
fn ground_vs(@builtin(vertex_index) vid: u32) -> GroundVSOut {
    let corners = array<vec2<f32>, 6>(
        vec2<f32>(-1.5, -1.5),
        vec2<f32>( 1.5, -1.5),
        vec2<f32>( 1.5,  1.5),
        vec2<f32>(-1.5, -1.5),
        vec2<f32>( 1.5,  1.5),
        vec2<f32>(-1.5,  1.5),
    );
    let c = corners[vid] * select(1.0, r.cloth.w / 1.5, r.cloth.x > 0.0);
    let wp = vec3<f32>(c.x, 0.0, c.y);
    var out: GroundVSOut;
    out.clipPos = r.viewProj * vec4<f32>(wp, 1.0);
    out.worldPos = wp;
    return out;
}

@fragment
fn ground_fs(in: GroundVSOut) -> @location(0) vec4<f32> {
    let p = in.worldPos.xz;
    let dist = length(p);
    let fade = 1.0 - smoothstep(0.65, 1.48, dist);

    // Subtle metric grid every 10 cm (0.1 m) with anti-aliased derivatives
    let coord = p / 0.10;
    let grid = abs(fract(coord - 0.5) - 0.5) / max(fwidth(coord), vec2<f32>(1.0e-4));
    let line = 1.0 - min(min(grid.x, grid.y), 1.0);

    let shadow = sampleShadow(in.worldPos + vec3<f32>(0.0, 0.001, 0.0), 0.0008);
    let shadowStrength = select(0.28, 0.45, r.grabTarget.w > 0.5);
    let lit = mix(1.0 - shadowStrength, 1.0, shadow);

    var base = mix(r.groundColor.rgb, r.gridColor.rgb, line * r.gridColor.a * fade);
    base *= lit;
    var color = mix(r.bgColor.rgb, base, fade);
    color = pow(clamp(color, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));
    return vec4<f32>(color, 1.0);
}

// --- Pull Tether Line Pass (rendered only while dragging in Pull mode) ---
@vertex
fn tether_vs(@builtin(vertex_index) vid: u32) -> @builtin(position) vec4<f32> {
    let pt = select(r.grabTarget.xyz, r.grabAnchor.xyz, vid == 0u);
    return r.viewProj * vec4<f32>(pt, 1.0);
}

@fragment
fn tether_fs() -> @location(0) vec4<f32> {
    return vec4<f32>(0.22, 0.52, 0.96, 0.92);
}
`;
