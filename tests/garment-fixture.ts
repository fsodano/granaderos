import { readFileSync } from 'node:fs';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { manifest, publishedActor } from './published-actor-fixture.ts';
import type { LoadedActor } from '../apps/web/lib/three/actor-assets.ts';

const publicRoot = new URL('../apps/web/public/', import.meta.url);
const loads = new Map<string, Promise<GLTF>>();

/** Garment GLB for the actor's gender, parsed without image decoders. */
export function loadGarments(gender = 'male'): Promise<GLTF> {
  const url = manifest.garments?.[gender]?.url;
  if (!url) {
    throw Error(`Missing garment library: ${gender}`);
  }
  const cached = loads.get(url);
  if (cached) {
    return cached;
  }
  const bytes = readFileSync(new URL(`.${url}`, publicRoot));
  const length = bytes.readUInt32LE(12);
  const doc: unknown = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) {
    throw Error('Invalid garment GLTF');
  }
  for (const key of ['images', 'textures', 'samplers']) {
    Reflect.deleteProperty(doc, key);
  }
  if ('materials' in doc) {
    const materials: unknown = doc.materials;
    if (!Array.isArray(materials)) {
      throw Error('Invalid garment materials');
    }
    doc.materials = materials.map((material: unknown) => {
      if (
        typeof material !== 'object' ||
        material === null ||
        !('name' in material) ||
        typeof material.name !== 'string'
      ) {
        throw Error('Invalid garment material');
      }
      return { name: material.name, ...('extras' in material ? { extras: material.extras } : {}) };
    });
  }
  const json = Buffer.from(JSON.stringify(doc)),
    padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]),
    binary = bytes.subarray(20 + length),
    header = Buffer.from(bytes.subarray(0, 20));
  header.writeUInt32LE(20 + padded.length + binary.length, 8);
  header.writeUInt32LE(padded.length, 12);
  const buffer = Buffer.concat([header, padded, binary]),
    promise = new GLTFLoader().parseAsync(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length),
      '',
    );
  loads.set(url, promise);
  return promise;
}

/** Published actor plus its garment library, as the runtime receives it. */
export async function dressedActor(id: string, lod = 1): Promise<LoadedActor> {
  const actor = await publishedActor(id, lod);
  return { ...actor, garments: await loadGarments(actor.appearance.gender) };
}
