import type { BufferAttribute, BufferGeometry, InterleavedBufferAttribute, Object3D } from 'three';
import { isMesh } from './scene-node-types';

type Attribute = BufferAttribute | InterleavedBufferAttribute;

const fitted = new WeakSet<BufferGeometry>();
const nativeTriangles = [1218, 414, 154];
/** Largest intended cloth gap between the central back panel and the coat. */
export const PONCHO_MAX_GAP_METRES = 0.02;
/** Extra clearance toward the sides, where the swinging arms need room. */
export const PONCHO_SIDE_GAP_METRES = 0.045;
/** How far a back-slung item is carried outside the back socket while the worn
 * poncho is on: the cloth stands off the coat, so the item rests on the poncho
 * instead of crossing through it. */
export const PONCHO_BACK_ITEM_STANDOFF_METRES = 0.06;
// The hem and the shoulder rim keep their authored silhouette; the torso
// between them is what ballooned behind the back.
const drapeBottom = 1.0,
  drapeBottomFull = 1.06,
  drapeTopFull = 1.44,
  drapeTop = 1.5;
const bandHeight = 0.02;
const sideGapStart = 0.12,
  sideGapEnd = 0.3;

function smoothstep(low: number, high: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}
/** Intended clearance from the coat at a given lateral offset. The poncho is
 * nearly against the spine in the middle and loose over the arms at the sides. */
export function ponchoGapMetres(x: number): number {
  const side = smoothstep(sideGapStart, sideGapEnd, Math.abs(x));
  return PONCHO_MAX_GAP_METRES + (PONCHO_SIDE_GAP_METRES - PONCHO_MAX_GAP_METRES) * side;
}
/** Backward-most coat surface per height band, interpolated between bands.
 * Only unowned vertices feed it, so the poncho cannot define its own target. */
function coatBackProfile(vertices: Set<number>, position: Attribute) {
  const bands = new Map<number, number>();
  for (const vertex of vertices) {
    const z = position.getZ(vertex);
    if (z >= 0) {
      continue;
    }
    const band = Math.floor(position.getY(vertex) / bandHeight),
      found = bands.get(band);
    if (found === undefined || z < found) {
      bands.set(band, z);
    }
  }
  const nearest = (band: number) => {
    for (let step = 0; step <= bands.size; step++) {
      const below = bands.get(band - step);
      if (below !== undefined) {
        return below;
      }
      const above = bands.get(band + step);
      if (above !== undefined) {
        return above;
      }
    }
    return 0;
  };
  return (y: number) => {
    const exact = y / bandHeight,
      low = Math.floor(exact),
      blend = exact - low;
    return nearest(low) * (1 - blend) + nearest(low + 1) * blend;
  };
}
/** Rebuild only the poncho normals from its moved triangles. The coat and the
 * other material roles keep their authored normals and folds. */
function rebuildPonchoNormals(
  index: BufferAttribute,
  owned: Set<number>,
  position: Attribute,
  normal: Attribute,
) {
  const sums = new Map<number, { x: number; y: number; z: number }>();
  const add = (vertex: number, nx: number, ny: number, nz: number) => {
    const sum = sums.get(vertex) ?? { x: 0, y: 0, z: 0 };
    sum.x += nx;
    sum.y += ny;
    sum.z += nz;
    sums.set(vertex, sum);
  };
  for (let offset = 0; offset < index.count; offset += 3) {
    const a = index.getX(offset),
      b = index.getX(offset + 1),
      c = index.getX(offset + 2);
    // A face touches the owned set through any of its vertices, and it may
    // only write the ones that are owned.
    if (!owned.has(a) && !owned.has(b) && !owned.has(c)) {
      continue;
    }
    const ax = position.getX(a),
      ay = position.getY(a),
      az = position.getZ(a),
      abx = position.getX(b) - ax,
      aby = position.getY(b) - ay,
      abz = position.getZ(b) - az,
      acx = position.getX(c) - ax,
      acy = position.getY(c) - ay,
      acz = position.getZ(c) - az,
      nx = aby * acz - abz * acy,
      ny = abz * acx - abx * acz,
      nz = abx * acy - aby * acx;
    for (const vertex of [a, b, c]) {
      if (owned.has(vertex)) {
        add(vertex, nx, ny, nz);
      }
    }
  }
  for (const [vertex, sum] of sums) {
    const length = Math.hypot(sum.x, sum.y, sum.z);
    if (length > 0) {
      normal.setXYZ(vertex, sum.x / length, sum.y / length, sum.z / length);
    }
  }
}

/** Worn garments cover the shoulders, so their drape reaches higher than the
 * native gaucho panel: fully clamped up the back, falloff only at the shoulder
 * rim, and the hem hangs free. */
export const WORN_PONCHO_BAND_BOTTOM = 1.0;
export const WORN_PONCHO_BAND_BOTTOM_FULL = 1.06;
export const WORN_PONCHO_BAND_TOP_FULL = 1.47;
export const WORN_PONCHO_BAND_TOP = 1.53;

/** Worn poncho garments, fitted per coat geometry. The cache is keyed by the
 * coat and poncho geometries, so every appearance and LOD gets its own drape
 * and every actor of the same appearance shares one deterministic result. */
const wornFitted = new WeakMap<BufferGeometry, WeakMap<BufferGeometry, BufferGeometry>>();

/** The poncho panel inside a coat geometry, by its constant atlas coordinate. */
function ponchoVertices(geometry: BufferGeometry): Set<number> | undefined {
  const uv = geometry.getAttribute('uv'),
    index = geometry.index;
  if (!uv || !index) {
    return undefined;
  }
  const owned = new Set<number>();
  for (let offset = 0; offset < index.count; offset += 3) {
    const triangle = [index.getX(offset), index.getX(offset + 1), index.getX(offset + 2)];
    if (
      triangle.every(
        (vertex) =>
          Math.abs(uv.getX(vertex) - 0.015625) < 1e-7 &&
          Math.abs(uv.getY(vertex) - 0.984375) < 1e-7,
      )
    ) {
      for (const vertex of triangle) {
        owned.add(vertex);
      }
    }
  }
  return owned;
}

/** Fit one worn poncho geometry against the coat beneath it. Returns the
 * cached fitted clone, or undefined when the meshes do not carry the needed
 * attributes. The source geometry is never modified. */
export function wornPonchoGeometry(
  coatGeometry: BufferGeometry,
  ponchoGeometry: BufferGeometry,
): BufferGeometry | undefined {
  let variants = wornFitted.get(coatGeometry);
  if (!variants) {
    wornFitted.set(coatGeometry, (variants = new WeakMap()));
  }
  const cached = variants.get(ponchoGeometry);
  if (cached) {
    return cached;
  }
  const coatPosition = coatGeometry.getAttribute('position'),
    position = ponchoGeometry.getAttribute('position'),
    normal = ponchoGeometry.getAttribute('normal'),
    index = ponchoGeometry.index;
  if (!coatPosition || !position || !normal || !index) {
    return undefined;
  }
  // The coat profile never uses the poncho panel itself as its own target.
  const panel = ponchoVertices(coatGeometry),
    coatVertices = new Set<number>();
  for (let vertex = 0; vertex < coatPosition.count; vertex++) {
    if (!panel?.has(vertex)) {
      coatVertices.add(vertex);
    }
  }
  const coatBack = coatBackProfile(coatVertices, coatPosition),
    geometry = ponchoGeometry.clone(),
    fittedPosition = geometry.getAttribute('position'),
    fittedNormal = geometry.getAttribute('normal'),
    fittedIndex = geometry.index;
  if (!fittedPosition || !fittedNormal || !fittedIndex) {
    return undefined;
  }
  const owned = new Set<number>();
  for (let vertex = 0; vertex < fittedPosition.count; vertex++) {
    const x = fittedPosition.getX(vertex),
      y = fittedPosition.getY(vertex),
      z = fittedPosition.getZ(vertex),
      height =
        smoothstep(WORN_PONCHO_BAND_BOTTOM, WORN_PONCHO_BAND_BOTTOM_FULL, y) *
        (1 - smoothstep(WORN_PONCHO_BAND_TOP_FULL, WORN_PONCHO_BAND_TOP, y));
    if (height === 0 || z >= 0) {
      continue;
    }
    const target = coatBack(y) - ponchoGapMetres(x);
    if (z >= target) {
      continue;
    }
    fittedPosition.setZ(vertex, z + (target - z) * height);
    owned.add(vertex);
  }
  if (owned.size) {
    rebuildPonchoNormals(fittedIndex, owned, fittedPosition, fittedNormal);
    fittedPosition.needsUpdate = true;
    fittedNormal.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  variants.set(ponchoGeometry, geometry);
  return geometry;
}

/** Fit every worn poncho garment mesh against the body coat. Identification
 * uses the garment item's own node signature, never the appearance id. */
export function fitWornPoncho(body: Object3D, garment: Object3D): void {
  let coat: { geometry: BufferGeometry } | undefined;
  body.traverse((node) => {
    if (!coat && isMesh(node) && /^Human_outfit_LOD[012]$/.test(node.name)) {
      coat = node;
    }
  });
  if (!coat) {
    return;
  }
  const coatGeometry = coat.geometry;
  garment.traverse((node) => {
    if (!isMesh(node) || !/poncho/i.test(node.name)) {
      return;
    }
    const fitted = wornPonchoGeometry(coatGeometry, node.geometry);
    if (fitted) {
      node.geometry = fitted;
      // Mark the mesh so the rendered geometry can be identified as fitted.
      node.userData['ponchoDrape'] = true;
    }
  });
}
/** Fit only the retained native poncho. Its constant atlas coordinate separates
 * the sewn panel from the coat beneath it, including the split coarse faces.
 * The back panel is pulled in to a bounded cloth gap over the torso, so it hangs
 * from the shoulders instead of ballooning behind them. This runs once on the
 * cached rest mesh, before actor skeletons are cloned. */
export function fitGauchoPoncho(root: Object3D, appearance: string) {
  if (appearance !== 'gaucho') {
    return;
  }
  root.traverse((object) => {
    if (!isMesh(object)) {
      return;
    }
    const match = /^Human_outfit_LOD([012])$/.exec(object.name),
      geometry = object.geometry;
    if (!match || fitted.has(geometry)) {
      return;
    }
    const position = geometry.getAttribute('position'),
      normal = geometry.getAttribute('normal'),
      uv = geometry.getAttribute('uv'),
      index = geometry.index;
    if (
      !position ||
      !normal ||
      !uv ||
      !index ||
      normal.count !== position.count ||
      uv.count !== position.count
    ) {
      return;
    }
    const owned = new Set<number>(),
      unowned = new Set<number>();
    let triangles = 0;
    for (let offset = 0; offset < index.count; offset += 3) {
      const triangle = [index.getX(offset), index.getX(offset + 1), index.getX(offset + 2)];
      const poncho = triangle.every(
        (vertex) =>
          Math.abs(uv.getX(vertex) - 0.015625) < 1e-7 &&
          Math.abs(uv.getY(vertex) - 0.984375) < 1e-7,
      );
      for (const vertex of triangle) {
        (poncho ? owned : unowned).add(vertex);
      }
      if (poncho) {
        triangles++;
      }
    }
    // Replacement outfits must opt in through their own fit. Never move a
    // vertex shared with the underlying coat or another material role.
    if (
      triangles !== nativeTriangles[Number(match[1])] ||
      [...owned].some((vertex) => unowned.has(vertex))
    ) {
      return;
    }
    const coatBack = coatBackProfile(unowned, position);
    for (const vertex of owned) {
      const x = position.getX(vertex),
        y = position.getY(vertex),
        z = position.getZ(vertex),
        height =
          smoothstep(drapeBottom, drapeBottomFull, y) * (1 - smoothstep(drapeTopFull, drapeTop, y));
      if (height === 0 || z >= 0) {
        continue;
      }
      const target = coatBack(y) - ponchoGapMetres(x);
      if (z >= target) {
        continue;
      }
      position.setZ(vertex, z + (target - z) * height);
    }
    rebuildPonchoNormals(index, owned, position, normal);
    position.needsUpdate = true;
    normal.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    fitted.add(geometry);
  });
}
