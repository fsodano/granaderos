/** Per-actor presentation variation derived from stable actor identity.
 * This is not gameplay RNG: the same key always yields the same phase. */
const HASH_OFFSET = 2166136261,
  HASH_PRIME = 16777619,
  HASH_UNIT = 4294967296;
export function actorMotionHash(key: string): number {
  let hash = HASH_OFFSET;
  for (let index = 0; index < key.length; index++) {
    hash = Math.imul(hash ^ key.charCodeAt(index), HASH_PRIME);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}
/** Normalized phase in [0, 1) so nearby actors never share one motion clock. */
export function actorPhaseFraction(key: string): number {
  return actorMotionHash(key) / HASH_UNIT;
}
