import { required } from './required';
import { isMesh, isSkinnedMesh } from './scene-node-types';
import {
  applySkinPalette,
  resolveActorAction,
  selectActorClipVariant,
} from '../../../../packages/game/public/game-runtime-api.ts';
import {
  AnimationMixer,
  AnimationAction,
  AnimationClip,
  AdditiveAnimationBlendMode,
  Group,
  Mesh,
  Bone,
  Skeleton,
  Material,
  MeshStandardMaterial,
  LoopOnce,
  LoopRepeat,
  Vector3,
  Object3D,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import {
  boundClip,
  type LoadedActor,
  type SocketSpec,
  type ClipSpec,
  type EquipmentSpec,
} from './actor-assets';
import { mirroredClip, fitMirroredSockets, withMirroredProps } from './clip-mirroring';
import {
  sampleAnimationTime,
  cueControlsAction,
  locomotionClockSeconds,
  type AnimationClockMotion,
} from './animation-clock';
import { TILE_METRES } from './projection';
import { SmoothedYaw, shortestAngleDelta } from './angular-motion';
import { GaitPhase, actorCrossFadeSeconds, isGait, phaseFraction } from './gait-continuity';
import {
  cachedMotionBridgeClip,
  captureSkeletonPose,
  sampleClipPose,
  type SkeletonPose,
} from './motion-bridge';
import { NativeBridgeGripFit } from './bridge-grip-fit';
import { NativeTurnPivotFit, PIVOT_END_RADIANS, PIVOT_MIN_TURN_RADIANS } from './turn-pivot-fit';
import { fitWornPoncho, PONCHO_BACK_ITEM_STANDOFF_METRES } from './gaucho-poncho-fit';
import { NativeGaitTransitionSupport } from './gait-transition-support';
import { NativeGestureBlendSupport } from './gesture-blend-support';
import { NativeReadyPatientContactFit as NativePatientContactFit } from './heal-patient-ready-fit';
import { NativeProneArmBlendSupport } from './prone-arm-blend-support';
import { NativeClimbContactFit } from './climb-contact-fit';
import { KNEEL_ENTRY_BRIDGE_SECONDS, NativeStanceSupport } from './stance-support-fit';
import { ActorIllustration } from './actor-illustration';
import { readableHumanClip } from './readable-human-stance';
import { boundLocomotionClip } from './locomotion-clip';
import { locomotionDriveClip } from './locomotion-drive';
import { fireRecoilClip } from './fire-recoil';
import { meleeImpactClip } from './melee-impact';
import { idleBreathingClip, idleBreathingTiming, neutralIdlePhase } from './idle-breathing';
import { idleArmGesturesClip } from './idle-arm-gestures';
import { relaxedStandingIdle } from './relaxed-standing-idle';
import type { ContactActorResolver } from './melee-contact-fit';
import { NativeReadyMeleeContactFit as NativeMeleeContactFit } from './melee-ready-contact-fit';
import type { ActorVisual } from './presentation';
import type { Motion } from '../../app/useUnitMotion';
export type { ContactActorResolver } from './melee-contact-fit';
type HandRole = 'handRight' | 'handLeft';
// The longest frame the animation clock advances; a stall must not jump a pose.
const MAX_FRAME_DELTA_SECONDS = 0.1;
// A larger position change is a reposition, not a turn: snap the yaw.
const YAW_TELEPORT_DISTANCE_SQUARED = (TILE_METRES * 2) ** 2;
// Authored gesture requirements are presentation metadata, not inventory moves.
// A replacement clip can override them with freeHands, including an empty list.
const gestureHands: Record<string, HandRole[]> = {
  heal: ['handRight', 'handLeft'],
  fitting: ['handRight', 'handLeft'],
  tool: ['handRight', 'handLeft'],
  breach: ['handRight', 'handLeft'],
  free: ['handRight', 'handLeft'],
  offer: ['handRight'],
  grab: ['handRight'],
  pickup: ['handRight'],
  equip: ['handRight'],
  door: ['handRight'],
  ration: ['handRight'],
  throw: ['handRight'],
  throwKnife: ['handRight'],
  bolas: ['handRight'],
  signal: ['handRight'],
};
/** Separate mesh parts can share one palette when their bind data is equal.
 * Bone identity is checked, so another actor or a horse can never share it. */
function shareSkeletons(root: Object3D) {
  const palettes: Skeleton[] = [];
  root.traverse((node) => {
    if (!isSkinnedMesh(node)) {
      return;
    }
    const source = node.skeleton;
    const shared = palettes.find(
      (other) =>
        other === source ||
        (other.bones.length === source.bones.length &&
          other.boneInverses.length === source.boneInverses.length &&
          other.bones.every(
            (bone, index) =>
              bone === source.bones[index] &&
              required(other.boneInverses[index]).equals(required(source.boneInverses[index])),
          )),
    );
    if (shared) {
      if (shared !== source) {
        node.skeleton = shared;
        source.dispose();
      }
    } else {
      palettes.push(source);
    }
  });
}
/** This object consumes presentation records. It cannot issue orders. */
export class ActorRuntime {
  private gaitSupport: NativeGaitTransitionSupport;
  private gestureSupport: NativeGestureBlendSupport;
  private patientFit: NativePatientContactFit;
  private proneArmSupport: NativeProneArmBlendSupport;
  private climbFit: NativeClimbContactFit | undefined;
  private stanceSupport: NativeStanceSupport;
  private meleeFit: NativeMeleeContactFit;
  private clothMeshes: {
    mesh: Mesh;
    prone: number;
    crouched: number;
    boot: number | undefined;
    bootClips: Set<string>;
  }[] = [];
  private clothProne = 0;
  private clothCrouched = 0;
  private clothActions = new Map<
    AnimationAction,
    {
      name: string;
      mirrored: boolean;
    }
  >();
  private actionHand: HandRole = 'handRight';
  private actionBarrel = 0;
  private seatActions = new Map<
    AnimationAction,
    {
      spec: ClipSpec;
      mounted: boolean;
    }
  >();
  private saddlePosition = new Vector3();
  readonly root = new Group();
  readonly model: Object3D;
  private mixer: AnimationMixer;
  private action: AnimationAction | null = null;
  private actionKey = '';
  private yaw = new SmoothedYaw();
  private gaitPhase = new GaitPhase();
  // A staggered bridge replaces the uniform whole-body crossfade.
  private pendingBridge:
    | {
        outgoing: SkeletonPose;
        fade: number;
        grip?: { primary: HandRole; support: HandRole };
      }
    | undefined;
  private bridge: { action: AnimationAction; clip: AnimationClip } | undefined;
  private bridgeGrip: NativeBridgeGripFit;
  private turnPivot: NativeTurnPivotFit;
  private clipSpec: ClipSpec | undefined;
  private ownedMaterials = new Set<Material>();
  private equipment = new Group();
  private equipmentKey = '';
  private clothesKey = '';
  private colorKey = '';
  private horse: Object3D | undefined;
  private horseMixer: AnimationMixer | undefined;
  private horseAction: AnimationAction | undefined;
  private horseClip = '';
  private visual: ActorVisual;
  private bones = new Map<string, Object3D>();
  private clothingMeshes: Mesh[] = [];
  private wearsPoncho = false;
  private attachedEquipment: Object3D[] = [];
  private equipmentMetadata = new WeakMap<
    Object3D,
    {
      hand: string;
      reference: string;
      itemId: string;
    }
  >();
  private temporaryProps = new Map<string, Object3D>();
  private completedCues = new Set<string>();
  private illustration = new ActorIllustration(this.ownedMaterials);
  readonly asset: LoadedActor;
  private onCueComplete: ((key: string, id: string) => void) | undefined;
  private contactActor: ContactActorResolver | undefined;
  readonly visualScale: number;
  constructor(
    asset: LoadedActor,
    visual: ActorVisual,
    onCueComplete?: (key: string, id: string) => void,
    contactActor?: ContactActorResolver,
    visualScale = 1,
  ) {
    this.asset = asset;
    this.onCueComplete = onCueComplete;
    this.contactActor = contactActor;
    this.visualScale = visualScale;

    if (!Number.isFinite(visualScale) || visualScale <= 0) {
      throw Error('Invalid actor visual scale');
    }
    this.visual = visual;
    this.model = clone(asset.body.scene);
    this.root.scale.setScalar(visualScale);
    this.root.add(this.model);
    this.root.name = visual.key;
    this.bridgeGrip = new NativeBridgeGripFit(this.model, asset.manifest.bones);
    this.turnPivot = new NativeTurnPivotFit(this.model, asset.manifest.bones);
    this.model.traverse((node) => {
      this.bones.set(node.name, node);
      if (isMesh(node)) {
        node.castShadow = true;
        node.receiveShadow = true;
        node.frustumCulled = false;
        const targets = node.morphTargetDictionary;
        if (targets?.['cloth_prone'] !== undefined && targets?.['cloth_crouched'] !== undefined) {
          this.clothMeshes.push({
            mesh: node,
            prone: targets['cloth_prone'],
            crouched: targets['cloth_crouched'],
            boot: targets['cloth_prone_boot_clearance'],
            bootClips: this.bootClips(node.userData['nativeClothBootSupport']),
          });
        }
      }
    });
    this.gaitSupport = new NativeGaitTransitionSupport(
      this.model,
      this.root,
      asset.appearance.parts?.['footwear']?.replace('{lod}', String(asset.lod)),
    );
    this.gestureSupport = new NativeGestureBlendSupport(
      this.model,
      this.root,
      asset.appearance.parts?.['footwear']?.replace('{lod}', String(asset.lod)),
    );
    this.patientFit = new NativePatientContactFit(this.model, this.root);
    this.proneArmSupport = new NativeProneArmBlendSupport(this.model, this.root);
    this.climbFit = new NativeClimbContactFit(this.model, this.root);
    this.stanceSupport = new NativeStanceSupport(this.model, asset.manifest.bones);
    const walkingClip = asset.animation.animations.find((clip) => clip.name === 'stand.walk.blade'),
      walkingSpec = asset.clips.find((clip) => clip.name === 'stand.walk.blade'),
      walkingSpeed = walkingSpec?.nativeStrideSpeed ?? walkingSpec?.locomotionSpeed;
    this.meleeFit = new NativeMeleeContactFit(
      this.model,
      this.root,
      asset.appearance.parts?.['footwear']?.replace('{lod}', String(asset.lod)),
      false,
      walkingClip && walkingSpeed ? { clip: walkingClip, speed: walkingSpeed } : undefined,
    );
    fitMirroredSockets(
      this.model,
      asset.appearance.sockets ?? asset.manifest.sockets ?? asset.manifest.rig?.sockets ?? {},
    );
    this.mixer = new AnimationMixer(this.model);
    if (asset.garments) {
      const clothing = clone(asset.garments.scene);
      const meshes: Mesh[] = [];
      clothing.traverse((node) => {
        if (isMesh(node)) {
          meshes.push(node);
        }
      });
      // A worn poncho is a separate garment mesh: drape it over this body's
      // coat exactly like the native gaucho panel. Run before the meshes are
      // re-parented into the body, while the garment root still owns them.
      fitWornPoncho(this.model, clothing);
      for (const mesh of meshes) {
        if (isSkinnedMesh(mesh)) {
          const bones = mesh.skeleton.bones.map((bone) => {
            const match = this.bones.get(bone.name);
            if (!(match instanceof Bone)) {
              throw Error(`Garment rig does not match ${asset.appearance.id}`);
            }
            return match;
          });
          mesh.bind(new Skeleton(bones, mesh.skeleton.boneInverses), mesh.bindMatrix);
        }
        mesh.visible = false;
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        this.model.add(mesh);
      }
      this.clothingMeshes = meshes;
      this.wearsPoncho = meshes.some((mesh) => mesh.userData['ponchoDrape'] === true);
    }
    if (asset.horse) {
      this.horse = clone(asset.horse.scene);
      this.root.add(this.horse);
      this.horse.traverse((node) => {
        if (isMesh(node)) {
          node.castShadow = true;
          node.receiveShadow = true;
          node.frustumCulled = false;
        }
      });
      this.horseMixer = new AnimationMixer(this.horse);
    }
    shareSkeletons(this.root);
    // Human detail is separate from the accepted horse and equipment finish.
    this.illustration.apply(this.model, 'human', asset.appearance.id);
    this.illustration.apply(this.root);
    this.update(visual, performance.now());
  }
  private bootClips(value: unknown): Set<string> {
    if (typeof value !== 'object' || value === null || !('clips' in value)) {
      return new Set();
    }
    const clips: unknown = value.clips;
    if (
      !Array.isArray(clips) ||
      !clips.every((clip: unknown): clip is string => typeof clip === 'string')
    ) {
      throw Error('Invalid native boot support clips');
    }
    return new Set(clips);
  }
  private setRotation(object: Object3D, rotation: readonly number[] | undefined) {
    const [x = 0, y = 0, z = 0] = rotation ?? [];
    object.rotation.set(x, y, z);
  }
  private socket(role: string, grip?: string) {
    const sockets =
      this.asset.appearance.sockets ??
      this.asset.manifest.sockets ??
      this.asset.manifest.rig?.sockets ??
      {};
    const spec: SocketSpec | undefined = sockets[grip ? `${role}_${grip}` : role] ?? sockets[role];
    return spec
      ? this.model.getObjectByName(spec.node)
      : this.bones.get(this.asset.manifest.bones[role] ?? role);
  }
  private dress(visual: ActorVisual) {
    const key = JSON.stringify(visual.garments);
    if (key === this.clothesKey) {
      return;
    }
    this.clothesKey = key;
    const garmentSpecs = this.asset.manifest.garments?.[this.asset.appearance.gender]?.items ?? {};
    const owned = Object.values(visual.garments).filter((id): id is string => Boolean(id));
    const hidden = new Set(owned.flatMap((id) => garmentSpecs[id]?.hideAppearanceParts ?? []));
    for (const [part, pattern] of Object.entries(this.asset.appearance.parts ?? {})) {
      const node = this.model.getObjectByName(pattern.replace('{lod}', String(this.asset.lod)));
      if (node) {
        node.visible = !hidden.has(part);
      }
    }
    for (const mesh of this.clothingMeshes) {
      mesh.visible = owned.some(
        (id) =>
          mesh.name === garmentSpecs[id]?.node ||
          mesh.name.startsWith(`${garmentSpecs[id]?.node}_`),
      );
    }
  }
  private palette(visual: ActorVisual) {
    if (visual.skin === this.colorKey) {
      return;
    }
    this.colorKey = visual.skin;
    const skinName = this.asset.appearance.materials?.['skin'] ?? 'Skin';
    this.model.traverse((node) => {
      if (!isMesh(node)) {
        return;
      }
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      const updated = materials.map((material) => {
        if (material.name !== skinName && material.userData['role'] !== 'skin') {
          return material;
        }
        let owned = material;
        if (!this.ownedMaterials.has(material)) {
          owned = material.clone();
          this.ownedMaterials.add(owned);
        }
        if (owned instanceof MeshStandardMaterial) {
          applySkinPalette(
            owned,
            this.asset.manifest.skinTones?.[visual.skin] ??
              { light: '#d5a788', brown: '#965d40', dark: '#51301f' }[
                visual.skin === 'brown' ? 'brown' : visual.skin === 'dark' ? 'dark' : 'light'
              ],
          );
        }
        return owned;
      });
      node.material = Array.isArray(node.material) ? updated : required(updated[0]);
    });
  }
  private itemSpec(id: string) {
    return this.asset.manifest.equipment.items[this.asset.manifest.equipment.aliases?.[id] ?? id];
  }
  private loadingItem(visual: ActorVisual, index = 0) {
    const reference = visual.action === 'reload' ? visual.cue?.work?.[index]?.hand : undefined;
    if (!reference) {
      return;
    }
    const item = visual.items.find(
      (item) => item.reference === reference && ['handRight', 'handLeft'].includes(item.socket),
    );
    if (!item) {
      throw Error(`Missing admitted loading hand: ${visual.key}:${reference}`);
    }
    return item;
  }
  private equip(visual: ActorVisual) {
    const key = JSON.stringify(visual.items);
    if (key === this.equipmentKey) {
      return;
    }
    this.equipmentKey = key;
    while (this.equipment.children[0]) {
      this.equipment.children[0].removeFromParent();
    }
    // Equipment children are attached to bones, so retain their references separately.
    for (const item of this.attachedEquipment) {
      item.removeFromParent();
    }
    this.attachedEquipment = [];
    for (const item of visual.items) {
      const spec = this.itemSpec(item.id);
      if (!spec) {
        throw Error(`Missing carried item: ${item.id}`);
      }
      const source = this.asset.equipment.scene.getObjectByName(spec.node);
      if (!source) {
        throw Error(`Missing equipment geometry: ${spec.node}`);
      }
      const role = item.socket === 'hip' ? (spec.stowedSocket ?? 'hipLeft') : item.socket;
      const socket = this.socket(
        role,
        ['handRight', 'handLeft'].includes(role) ? spec.grip : undefined,
      );
      if (!socket) {
        throw Error(`Missing ${role} socket: ${visual.appearance}`);
      }
      const object = source.clone(true);
      object.name = `${item.reference}:${item.id}`;
      object.position.fromArray(spec.position ?? [0, 0, 0]);
      this.setRotation(object, spec.rotation);
      if (role === 'back' && this.wearsPoncho) {
        // The worn poncho stands off the coat, so a back-slung item crosses the
        // cloth: carry it along the socket's outward axis onto the poncho.
        object.position.x += PONCHO_BACK_ITEM_STANDOFF_METRES;
      }
      object.scale.setScalar(spec.scale ?? 1);
      for (const fitting of Object.values(item.fittings ?? {})) {
        const fit = this.asset.manifest.equipment.fittings?.[fitting.fittingPattern];
        if (!fit) {
          throw Error(`Missing fitting: ${fitting.fittingPattern}`);
        }
        const source = this.asset.equipment.scene.getObjectByName(fit.node);
        if (!source) {
          throw Error(`Missing fitting geometry: ${fit.node}`);
        }
        const attachment = source.clone(true);
        attachment.name = `fitting:${fitting.fittingPattern}`;
        attachment.position.fromArray(fit.position ?? [0, 0, 0]);
        this.setRotation(attachment, fit.rotation);
        attachment.scale.setScalar(fit.scale ?? 1);
        object.add(attachment);
      }
      this.equipmentMetadata.set(object, {
        hand: item.socket,
        reference: item.reference,
        itemId: item.id,
      });
      object.userData['hand'] = item.socket;
      object.userData['reference'] = item.reference;
      object.userData['itemId'] = item.id;
      this.illustration.apply(object);
      object.traverse((node) => {
        if (isMesh(node)) {
          node.castShadow = true;
          node.receiveShadow = true;
        }
      });
      socket.add(object);
      this.attachedEquipment.push(object);
    }
  }
  private itemTransform(object: Object3D, spec: EquipmentSpec) {
    object.position.fromArray(spec.position ?? [0, 0, 0]);
    this.setRotation(object, spec.rotation);
    object.scale.setScalar(spec.scale ?? 1);
  }
  private propHand(socketName: string): HandRole | undefined {
    const sockets =
      this.asset.appearance.sockets ??
      this.asset.manifest.sockets ??
      this.asset.manifest.rig?.sockets ??
      {};
    for (const [role, spec] of Object.entries(sockets)) {
      if (spec.node === socketName) {
        if (role.startsWith('handRight')) {
          return 'handRight';
        }
        if (role.startsWith('handLeft')) {
          return 'handLeft';
        }
      }
    }
    let node = this.model.getObjectByName(socketName);
    while (node) {
      for (const role of ['handRight', 'handLeft'] as const) {
        if (node.name === this.asset.manifest.bones[role]) {
          return role;
        }
      }
      node = node.parent ?? undefined;
    }
    return undefined;
  }
  private placeEquipment(time: number) {
    const spec = this.clipSpec;
    if (!spec) {
      return;
    }
    const free = new Set(spec.freeHands ?? gestureHands[spec.gesture ?? ''] ?? []),
      propHands = new Set<HandRole>();
    if (this.visual.action === 'reload' && this.visual.equipment === 'short-gun') {
      free.add(this.actionHand === 'handLeft' ? 'handRight' : 'handLeft');
    }
    for (const cue of spec.propCues ?? []) {
      if (time >= cue.start && time <= cue.end) {
        const hand = this.propHand(cue.socket);
        if (hand) {
          propHands.add(hand);
        }
      }
    }
    for (const object of this.attachedEquipment) {
      const hand = required(this.equipmentMetadata.get(object)).hand,
        item = this.itemSpec(required(this.equipmentMetadata.get(object)).itemId);
      if (!item) {
        continue;
      }
      const held = hand === 'handRight' || hand === 'handLeft';
      const weapon =
        ['rifle', 'pistol', 'sabre', 'knife', 'lance'].includes(item.category ?? '') ||
        ['rifle', 'pistol', 'sabre'].includes(item.grip ?? '');
      const handProp = spec.handProps?.find(
        (prop) => prop.hand === hand && prop.categories.includes(item.category ?? ''),
      );
      const release = handProp?.untilMarker ? spec.markers?.[handProp.untilMarker] : undefined;
      if (handProp?.untilMarker && !Number.isFinite(release)) {
        throw Error(`Missing held prop marker: ${handProp.untilMarker}`);
      }
      // A thrown item stays in the hand through preparation, then leaves at
      // the authored release marker. This changes visibility, never ownership.
      object.visible = release === undefined || time < release;
      // Active tools and supplies remain visible for their own gestures. Timed
      // props claim their hand even when the current item is a tool.
      const patientSupply = this.patientFit.suppliesStowed && item.node === 'item_medkits';
      const stow =
        held &&
        (patientSupply ||
          ((hand === 'handRight' || hand === 'handLeft') && propHands.has(hand)) ||
          (weapon && (hand === 'handRight' || hand === 'handLeft') && free.has(hand) && !handProp));
      const stowItem = stow
        ? spec.stowItems?.find((fitting) => fitting.categories.includes(item.category ?? ''))
        : undefined;
      const role = stow
        ? (stowItem?.socket ?? item.stowedSocket ?? 'hipLeft')
        : hand === 'hip'
          ? (item.stowedSocket ?? 'hipLeft')
          : hand;
      const target = this.socket(
        role,
        ['handRight', 'handLeft'].includes(role) ? item.grip : undefined,
      );
      if (!target) {
        throw Error(
          `Missing ${role} socket for presentation item: ${required(this.equipmentMetadata.get(object)).itemId}`,
        );
      }
      if (object.parent !== target) {
        target.add(object);
      }
      // Native loading clips slide the supporting palm along the barrel.
      // The authored offset follows that clip's clock and returns to zero;
      // inventory ownership and the geometry's dimensions stay unchanged.
      this.itemTransform(object, item);
      if (patientSupply) {
        this.patientFit.stowSupply(object);
      }
      if (stowItem) {
        if (stowItem.position) {
          object.position.x += required(stowItem.position[0]);
          object.position.y += required(stowItem.position[1]);
          object.position.z += required(stowItem.position[2]);
        }
        if (stowItem.rotation) {
          this.setRotation(object, stowItem.rotation);
        }
      }
      const grip =
        !stow && held ? spec.gripOffsets?.find((offset) => offset.hand === hand) : undefined;
      if (grip?.keys.length) {
        let position = required(grip.keys[0]).position;
        for (let index = 1; index < grip.keys.length; index++) {
          const a = required(grip.keys[index - 1]),
            b = required(grip.keys[index]);
          if (time >= b.time) {
            position = b.position;
            continue;
          }
          const fraction = Math.max(0, (time - a.time) / (b.time - a.time));
          position = a.position.map(
            (value, axis) => value + (required(b.position[axis]) - value) * fraction,
          );
          break;
        }
        object.position.x += required(position[0]);
        object.position.y += required(position[1]);
        object.position.z += required(position[2]);
      }
      object.userData['presentationStowed'] = stow;
    }
  }
  update(visual: ActorVisual, now: number) {
    if (!cueControlsAction(visual.action, visual.cue)) {
      visual = this.withoutCue(visual);
    }
    const cueKey = visual.cue ? `${visual.cue.id}:${visual.cue.phase ?? ''}` : '';
    if (cueKey && this.completedCues.has(cueKey)) {
      visual = this.restVisual(visual);
    }
    this.visual = visual;
    this.gaitPhase.seed(visual.key);
    const [positionX, positionY, positionZ] = visual.position,
      moved =
        (this.root.position.x - positionX) ** 2 +
        (this.root.position.y - positionY) ** 2 +
        (this.root.position.z - positionZ) ** 2;
    if (!this.yaw.initialized || moved > YAW_TELEPORT_DISTANCE_SQUARED) {
      this.yaw.reset(visual.yaw);
    }
    this.root.position.fromArray(visual.position);
    this.root.rotation.y = this.yaw.value;
    this.palette(visual);
    this.dress(visual);
    this.equip(visual);
    const request = {
      action: visual.action,
      posture: visual.cue?.fromPosture ?? visual.posture,
      mounted: visual.cue?.fromPosture ? visual.cue.fromPosture === 'mounted' : visual.mounted,
      equipment: visual.equipment,
    };
    const spec = resolveActorAction(request);
    if (!spec) {
      throw Error(`Unsupported character action: ${JSON.stringify(request)}`);
    }
    let workIndex: number | undefined;
    if (visual.action === 'reload' && visual.cue?.work?.length) {
      const bound = boundClip(this.asset.clips, this.asset.animation.animations, spec.clip);
      workIndex = sampleAnimationTime({
        clip: { ...bound.spec, duration: bound.clip.duration },
        action: visual.action,
        ...(visual.cue ? { cue: visual.cue } : {}),
        now,
      }).workIndex;
    }
    const loadingItem = this.loadingItem(visual, workIndex),
      mainItem = loadingItem ?? visual.items.find((item) => item.socket === 'handRight');
    const itemSemantic =
      (mainItem && this.itemSpec(mainItem.id)?.clipOverrides?.[spec.clip]) ?? spec.clip;
    const barrel = loadingItem ? (visual.cue?.work?.[workIndex ?? 0]?.barrel ?? 0) : 0,
      barrelClips = this.asset.clips.find((clip) => clip.name === itemSemantic)?.barrelClips;
    if (barrelClips && !barrelClips[barrel]) {
      throw Error(`Missing admitted loading barrel: ${visual.key}:${barrel}`);
    }
    const semantic = selectActorClipVariant(barrelClips?.[barrel] ?? itemSemantic, visual.cue?.id);
    const { spec: sourceSpec, clip: sourceClip } = boundLocomotionClip(this.asset, semantic);
    const selectedHand = loadingItem?.socket ?? visual.cue?.hand ?? 'handRight';
    if (selectedHand !== 'handRight' && selectedHand !== 'handLeft') {
      throw Error('Loading item has no hand');
    }
    const hand = selectedHand,
      mirror =
        hand === 'handLeft' &&
        visual.equipment === 'short-gun' &&
        ['aim', 'fire', 'reload'].includes(visual.action);
    if (mirror && !this.asset.manifest.animationMirroring) {
      throw Error(`Missing left-hand animation mapping: ${this.asset.appearance.id}`);
    }
    let resting = sourceClip;
    const leftItem = visual.items.find((item) => item.socket === 'handLeft'),
      leftBlade =
        leftItem && ['sabre', 'knife'].includes(this.itemSpec(leftItem.id)?.category ?? '');
    const relaxedBlade =
      visual.relaxedIdle &&
      (semantic === 'stand.idle.blade' || semantic === 'stand.idle.knife') &&
      (!leftItem || leftBlade);
    if (semantic === 'stand.idle.long-gun' || semantic === 'stand.idle.short-gun' || relaxedBlade) {
      const neutral = boundClip(
          this.asset.clips,
          this.asset.animation.animations,
          'stand.idle.unarmed',
        ).clip,
        carry = boundClip(
          this.asset.clips,
          this.asset.animation.animations,
          semantic.replace('.idle.', '.walk.'),
        ).clip;
      const offhandPistol = visual.items.some(
        (item) => item.socket === 'handLeft' && this.itemSpec(item.id)?.category === 'pistol',
      );
      const bladeSocket =
        relaxedBlade && mainItem
          ? this.socket('handRight', this.itemSpec(mainItem.id)?.grip)?.name
          : undefined;
      const offhandBladeSocket =
        relaxedBlade && leftBlade
          ? this.socket('handLeft', this.itemSpec(required(leftItem).id)?.grip)?.name
          : undefined;
      resting = relaxedStandingIdle(
        sourceClip,
        this.asset.body.scene,
        this.asset.manifest.bones,
        semantic,
        neutral,
        carry,
        offhandPistol,
        this.asset.manifest.animationMirroring,
        bladeSocket,
        offhandBladeSocket,
        Boolean(visual.relaxedIdle),
      );
    }
    const posed = readableHumanClip(
      resting,
      this.asset.body.scene,
      this.asset.manifest.bones,
      semantic,
      {
        plantFeet: Boolean(visual.relaxedIdle),
        ...(this.asset.appearance.parts?.['footwear']
          ? {
              footwearName: this.asset.appearance.parts['footwear'].replace(
                '{lod}',
                String(this.asset.lod),
              ),
            }
          : {}),
      },
    );
    // A long gun or lance uses the supporting hand even without a second
    // inventory record. Every other held item reserves its actual hand.
    const twoHandedIdle = visual.equipment === 'long-gun' || semantic === 'stand.idle.lance';
    const freeHands = {
      handLeft: !twoHandedIdle && !visual.items.some((item) => item.socket === 'handLeft'),
      handRight: !twoHandedIdle && !visual.items.some((item) => item.socket === 'handRight'),
    };
    const driven = locomotionDriveClip(
      posed,
      this.asset.body.scene,
      this.asset.manifest.bones,
      semantic,
      {
        speed: ((visual.motion?.speed ?? 0) * TILE_METRES) / this.visualScale,
        freeHands,
      },
    );
    const breathing = idleBreathingClip(
        driven,
        this.asset.body.scene,
        this.asset.manifest.bones,
        semantic,
      ),
      idleTiming = breathing !== driven ? idleBreathingTiming(visual.key) : undefined;
    // Keep the accepted breathing clock; the gesture only replaces free-arm
    // rotations within that same cycle and never admits a combat guard.
    const gesturing =
      visual.relaxedIdle && idleTiming
        ? idleArmGesturesClip(
            breathing,
            this.asset.body.scene,
            this.asset.manifest.bones,
            freeHands,
          )
        : breathing;
    const clip = fireRecoilClip(
      meleeImpactClip(
        mirror
          ? mirroredClip(
              gesturing,
              this.asset.body.scene,
              required(this.asset.manifest.animationMirroring),
            )
          : gesturing,
        this.asset.body.scene,
        this.asset.manifest.bones,
        semantic,
        sourceSpec.markers,
      ),
      this.asset.body.scene,
      this.asset.manifest.bones,
      semantic,
      sourceSpec.markers,
      visual.equipment === 'long-gun',
      hand,
    );
    const clipSpec = mirror
      ? withMirroredProps(sourceSpec, this.asset.body.scene)
      : idleTiming
        ? { ...sourceSpec, playbackRate: clip.duration / idleTiming.period }
        : sourceSpec;
    const key = `${semantic}:${hand}:${visual.cue?.id ?? ''}:${clip.uuid}`;
    if (key !== this.actionKey) {
      // A new action owns the body; no earlier bridge may keep steering it.
      this.releaseBridge();
      this.pendingBridge = undefined;
      const previous = this.action,
        previousSpec = this.clipSpec,
        previousPhase = previous
          ? phaseFraction(previous.time, previous.getClip().duration)
          : undefined,
        gaitContinuation = previousPhase !== undefined && isGait(previousSpec) && isGait(clipSpec),
        kneelEntryBridge =
          !visual.cue &&
          previousSpec?.posture === 'standing' &&
          clipSpec.posture === 'crouched' &&
          (clipSpec.gesture === 'idle' || clipSpec.gesture === 'aim'),
        fade = kneelEntryBridge
          ? KNEEL_ENTRY_BRIDGE_SECONDS
          : actorCrossFadeSeconds(previousSpec, clipSpec),
        // The live pose, including procedural layers, is the exact start of
        // the bridge. A fire shot keeps its existing immediate stop.
        outgoingPose =
          previous && !(visual.action === 'fire' && visual.cue?.shotHand)
            ? captureSkeletonPose(this.model)
            : undefined;
      if (gaitContinuation && previousPhase !== undefined) {
        const raw = locomotionClockSeconds(
          { ...clipSpec, duration: clip.duration },
          this.motionInClipSpace(visual.motion),
        );
        if (raw !== undefined) {
          this.gaitPhase.continueFrom(previousPhase, raw, clip.duration);
        }
      }
      this.gaitSupport.begin(this.clipSpec, clipSpec, this.mixer.time, clip);
      this.gestureSupport.begin(
        this.clipSpec,
        clipSpec,
        this.mixer.time,
        clip,
        this.action?.getClip(),
        this.action?.time ?? 0,
      );
      this.proneArmSupport.begin(this.clipSpec, clipSpec, this.mixer.time);
      // Changing which hand is free must not restart the breathing cycle.
      const continuedIdlePhase =
        idleTiming && this.actionKey.startsWith(`${semantic}:`) && previous
          ? previous.time / previous.getClip().duration
          : undefined;
      this.action = this.mixer.clipAction(clip);
      this.action.reset();
      this.action.enabled = true;
      this.action.clampWhenFinished = !clipSpec.loop;
      this.action.setLoop(clipSpec.loop ? LoopRepeat : LoopOnce, clipSpec.loop ? Infinity : 1);
      this.action.play();
      if (idleTiming) {
        // A stopped gait enters the breath cycle at its neutral trough; other
        // entries keep the actor's seeded phase or continue an idle cycle.
        const entryPhase =
          continuedIdlePhase ?? (isGait(previousSpec) ? neutralIdlePhase : idleTiming.phase);
        this.action.time = entryPhase * clip.duration;
      } else if (gaitContinuation && previousPhase !== undefined) {
        // The next distance sample continues this phase; start the blend there.
        this.action.time = previousPhase * clip.duration;
      }
      if (previous && previous !== this.action) {
        if (visual.action === 'fire' && visual.cue?.shotHand) {
          previous.stop();
        } else {
          // The incoming action runs at full weight; the additive bridge
          // reproduces the outgoing pose and overlaps each bone group away.
          if (outgoingPose) {
            this.pendingBridge = {
              outgoing: outgoingPose,
              fade,
              ...(visual.equipment === 'long-gun'
                ? {
                    grip: {
                      primary: hand,
                      support: hand === 'handRight' ? 'handLeft' : 'handRight',
                    },
                  }
                : {}),
            };
          }
          previous.stop();
        }
      }
      this.actionKey = key;
      this.clipSpec = clipSpec;
      if (this.horse) {
        this.seatActions.set(this.action, {
          spec: clipSpec,
          mounted: visual.mounted || visual.cue?.fromPosture === 'mounted',
        });
      }
      if (this.clothMeshes.some((cloth) => cloth.boot !== undefined)) {
        this.clothActions.set(this.action, {
          name: sourceClip.name,
          mirrored: mirror,
        });
      }
    }
    this.actionHand = hand;
    this.actionBarrel = barrel;
    if (this.horse && this.horseMixer) {
      const horseAction =
          visual.action === 'run' ? 'run' : visual.action === 'walk' ? 'walk' : 'idle',
        horseClip = this.asset.manifest.horse?.actions?.[horseAction];
      if (horseClip && horseClip !== this.horseClip) {
        const clip = required(this.asset.horse).animations.find((clip) => clip.name === horseClip);
        if (!clip) {
          throw Error(`Missing horse action: ${horseClip}`);
        }
        const previous = this.horseAction;
        this.horseAction = this.horseMixer.clipAction(clip).reset().play();
        if (previous) {
          this.horseAction.crossFadeFrom(previous, 0.15, false);
        }
        this.horseClip = horseClip;
      }
      this.horse.visible =
        visual.mounted ||
        ['mount', 'dismount'].includes(visual.action) ||
        visual.cue?.fromPosture === 'mounted';
    }
    this.placeEquipment(this.action?.time ?? 0);
  }
  private withoutCue(visual: ActorVisual): ActorVisual {
    const copy = { ...visual };
    delete copy.cue;
    return copy;
  }
  private restVisual(visual: ActorVisual): ActorVisual {
    const life =
      visual.action === 'die'
        ? 'dead'
        : visual.action === 'collapse'
          ? 'unconscious'
          : visual.action === 'knockdown'
            ? 'idle'
            : visual.action === 'dead' || visual.action === 'unconscious'
              ? visual.action
              : visual.idleAction;
    return { ...this.withoutCue(visual), action: life };
  }
  private timedProps(time: number) {
    const desired = new Set<string>();
    for (const cue of this.clipSpec?.propCues ?? []) {
      if (time < cue.start || time > cue.end) {
        continue;
      }
      const key = `${cue.item}:${cue.socket}`;
      desired.add(key);
      const spec = this.asset.manifest.equipment.items[cue.item],
        source = spec && this.asset.equipment.scene.getObjectByName(spec.node),
        socket = this.model.getObjectByName(cue.socket);
      if (!source || !socket) {
        throw Error(`Missing timed prop or socket: ${key}`);
      }
      if (cue.scale !== undefined && !(Number.isFinite(cue.scale) && cue.scale > 0)) {
        throw Error(`Invalid timed prop scale: ${key}`);
      }
      let object = this.temporaryProps.get(key);
      if (!object) {
        object = source.clone(true);
        this.illustration.apply(object);
        socket.add(object);
        this.temporaryProps.set(key, object);
      }
      object.position.fromArray(cue.position ?? spec.position ?? [0, 0, 0]);
      this.setRotation(object, cue.rotation ?? spec.rotation);
      object.scale.setScalar((spec.scale ?? 1) * (cue.scale ?? 1));
    }
    for (const [key, object] of this.temporaryProps) {
      if (!desired.has(key)) {
        object.removeFromParent();
        this.temporaryProps.delete(key);
      }
    }
  }
  private poseCloth(delta: number) {
    if (!this.clothMeshes.length || !this.action || !this.clipSpec) {
      return;
    }
    const spec = this.clipSpec,
      time = this.action.time,
      duration = this.action.getClip().duration,
      posture = spec.posture ?? this.visual.posture;
    let prone = posture === 'prone' ? 1 : 0,
      crouched = posture === 'crouched' ? 1 : 0;
    if (spec.gesture === 'transition') {
      const fraction = Math.max(0, Math.min(1, time / duration)),
        from = spec.fromPosture,
        to = spec.toPosture;
      prone = (from === 'prone' ? 1 - fraction : 0) + (to === 'prone' ? fraction : 0);
      crouched = (from === 'crouched' ? 1 - fraction : 0) + (to === 'crouched' ? fraction : 0);
    } else if (['dead', 'unconscious'].includes(spec.gesture ?? '')) {
      prone = 1;
      crouched = 0;
    } else if (['die', 'collapse', 'knockdown'].includes(spec.gesture ?? '')) {
      const fraction = Math.max(0, Math.min(1, time / (spec.markers?.['ground'] ?? duration)));
      prone += (1 - prone) * fraction;
      crouched *= 1 - fraction;
    } else if (spec.gesture === 'recover') {
      const fraction = Math.max(0, Math.min(1, time / duration));
      prone = 1 - fraction;
      crouched = 0;
    }
    // The same animation clock drives body and cloth. This short smoothing
    // follows ordinary clip crossfades without adding a cloth simulation.
    const blend = 1 - Math.exp(-Math.max(0, delta) / 0.045);
    this.clothProne += (prone - this.clothProne) * blend;
    this.clothCrouched += (crouched - this.clothCrouched) * blend;
    for (const [action] of this.clothActions) {
      if (action !== this.action && (!action.enabled || !action.isScheduled())) {
        this.clothActions.delete(action);
      }
    }
    for (const { mesh, prone, crouched, boot, bootClips } of this.clothMeshes) {
      required(mesh.morphTargetInfluences)[prone] = this.clothProne;
      required(mesh.morphTargetInfluences)[crouched] = this.clothCrouched;
      // Use the actual native crossfade weights, including paid actions held
      // at timeScale zero. Crawling and mirrored lower poses keep their source.
      if (boot !== undefined) {
        let weight = 0;
        for (const [action, clip] of this.clothActions) {
          if (
            action.enabled &&
            action.isScheduled() &&
            !clip.mirrored &&
            bootClips.has(clip.name)
          ) {
            weight += action.getEffectiveWeight();
          }
        }
        required(mesh.morphTargetInfluences)[boot] = Math.min(this.clothProne, Math.max(0, weight));
      }
    }
  }
  private placeRider(saddle: number[] | undefined) {
    this.model.position.set(0, 0, 0);
    let totalWeight = 0;
    for (const [action, { spec, mounted }] of this.seatActions) {
      if (!action.enabled || !action.isScheduled()) {
        if (action !== this.action) {
          this.seatActions.delete(action);
        }
        continue;
      }
      const blend = action.getEffectiveWeight();
      totalWeight += blend;
      if (!spec.seatAnchor || !saddle) {
        continue;
      }
      let weight = mounted ? 1 : 0;
      const keys = spec.seatWeight;
      if (keys?.length) {
        weight = required(keys[0]).weight;
        for (let index = 1; index < keys.length; index++) {
          const a = required(keys[index - 1]),
            b = required(keys[index]);
          if (action.time >= b.time) {
            weight = b.weight;
            continue;
          }
          weight =
            a.weight +
            (b.weight - a.weight) * Math.max(0, (action.time - a.time) / (b.time - a.time));
          break;
        }
      }
      this.model.position.x +=
        (required(saddle[0]) - required(spec.seatAnchor[0])) * weight * blend;
      this.model.position.y +=
        (required(saddle[1]) - required(spec.seatAnchor[1])) * weight * blend;
      this.model.position.z +=
        (required(saddle[2]) - required(spec.seatAnchor[2])) * weight * blend;
    }
    // Match the body's animation weights, including interrupted crossfades.
    // Mount clips already use horse coordinates; seated clips use native
    // body coordinates. Switching their offsets before the pose caused a jump.
    if (totalWeight > 1) {
      this.model.position.divideScalar(totalWeight);
    }
  }
  /** Presentation motion converted from tiles to the clip's metre space.
   * Total path length, not net displacement, keeps the gait phase through turns. */
  private motionInClipSpace(motion: Motion | undefined): AnimationClockMotion | undefined {
    if (!motion) {
      return undefined;
    }
    const yaw = this.visual.yaw,
      projected = (x = 0, y = 0) => x * Math.sin(yaw) + y * Math.cos(yaw),
      strafe = this.visual.action === 'strafeLeft' || this.visual.action === 'strafeRight',
      direction = strafe ? 1 : projected(motion.travelX, motion.travelY) < 0 ? -1 : 1,
      elapsedDistance =
        motion.elapsedDistance === undefined ? undefined : motion.elapsedDistance * TILE_METRES,
      speed = (motion.speed ?? 0) * TILE_METRES;
    return {
      ...motion,
      ...(elapsedDistance === undefined
        ? {}
        : {
            elapsedDistance: elapsedDistance / this.visualScale,
            signedDistance: (elapsedDistance * direction) / this.visualScale,
          }),
      speed: speed / this.visualScale,
      signedForwardSpeed: (direction * speed) / this.visualScale,
    };
  }
  /** Turn the pending transition into one additive bridge action. The incoming
   * action keeps running underneath, so its clock never pauses or jumps. */
  private materializeBridge() {
    const pending = this.pendingBridge,
      action = this.action;
    if (!pending || !action) {
      return;
    }
    this.pendingBridge = undefined;
    const incoming = sampleClipPose(this.asset.body.scene, action.getClip(), action.time),
      clip = cachedMotionBridgeClip(pending.outgoing, incoming, pending.fade),
      bridge = this.mixer.clipAction(clip);
    bridge.blendMode = AdditiveAnimationBlendMode;
    bridge.setLoop(LoopOnce, 1);
    bridge.clampWhenFinished = true;
    bridge.play();
    this.bridge = { action: bridge, clip };
    if (pending.grip) {
      this.bridgeGrip.begin(pending.grip.primary, pending.grip.support);
    }
  }
  private releaseBridge() {
    if (!this.bridge) {
      return;
    }
    this.bridge.action.stop();
    this.mixer.uncacheAction(this.bridge.clip, this.model);
    this.bridgeGrip.end();
    this.bridge = undefined;
  }
  tick(delta: number, now: number, reducedMotion = false, ambientPaused = false) {
    if (!this.action || !this.clipSpec) {
      return;
    }
    this.patientFit.restore();
    this.proneArmSupport.restore();
    this.gestureSupport.restore();
    this.gaitSupport.restore();
    this.meleeFit.restore();
    this.stanceSupport.restore();
    this.bridgeGrip.restore();
    this.turnPivot.restore();
    const frameDelta = Math.min(delta, MAX_FRAME_DELTA_SECONDS),
      visual = this.visual,
      // A stationary actor turning in place may pivot; locomotion keeps its
      // own footwork and keeps the existing large-turn snap.
      stationaryTurn =
        !visual.motion?.moving &&
        !visual.mounted &&
        visual.posture === 'standing' &&
        !visual.cue &&
        (visual.action === 'idle' || visual.action === 'aim');
    this.root.rotation.y = this.yaw.approach(visual.yaw, frameDelta, !stationaryTurn);
    this.climbFit?.restore();
    const clip = this.action.getClip(),
      motion = visual.motion,
      idlePaused = ambientPaused && visual.action === 'idle',
      clipMotion = this.motionInClipSpace(motion);
    // Total path length keeps gait phase through turns. Net displacement loses
    // distance on curved paths; projecting it onto a new facing loses more.
    const timing = sampleAnimationTime({
      clip: { ...this.clipSpec, duration: clip.duration },
      action: visual.action,
      ...(visual.cue ? { cue: visual.cue } : {}),
      ...(clipMotion ? { motion: clipMotion } : {}),
      phaseOffsetSeconds: this.gaitPhase.offsetSeconds(clip.duration),
      now,
      reducedMotion,
    });
    const loadingItem = this.loadingItem(visual, timing.workIndex);
    const barrel = visual.cue?.work?.[timing.workIndex ?? 0]?.barrel ?? 0;
    if (loadingItem && (loadingItem.socket !== this.actionHand || barrel !== this.actionBarrel)) {
      this.update(visual, now);
      this.tick(0, now, reducedMotion, ambientPaused);
      return;
    }
    if (timing.complete && visual.cue && !this.clipSpec.loop) {
      // Retain the exact terminal pose while it blends to the resting clip.
      this.action.time = timing.time ?? clip.duration;
      this.action.timeScale = 0;
      this.mixer.update(0);
      const id = visual.cue.id;
      this.completedCues.add(`${id}:${visual.cue.phase ?? ''}`);
      this.update(this.restVisual(visual), now);
      this.onCueComplete?.(visual.key, id);
      this.tick(0, now, reducedMotion, ambientPaused);
      return;
    }
    // Pause the ambient clip, not the mixer clock: an explicit aim-to-rest
    // crossfade must still finish while campaign time is paused.
    this.action.timeScale = idlePaused ? 0 : timing.rate;
    if (timing.time !== undefined) {
      this.action.time = timing.time;
    }
    if (motion?.moving && motion.climbGeometry && this.clipSpec.climbSupport) {
      const down = visual.action === 'climbDown',
        fraction = required(this.climbFit).nativeFraction(
          motion.climbGeometry,
          down ? 1 - (motion.segmentFraction ?? 0) : (motion.segmentFraction ?? 0),
          this.clipSpec,
        );
      this.action.time = clip.duration * (down ? 1 - fraction : fraction);
    }
    this.materializeBridge();
    this.mixer.update(Math.min(delta, MAX_FRAME_DELTA_SECONDS));
    if (this.bridge && this.bridge.action.time >= this.bridge.clip.duration - 1e-6) {
      this.releaseBridge();
    }
    if (motion?.moving && motion.climbGeometry && this.clipSpec.climbSupport) {
      this.climbFit?.apply(
        motion.climbGeometry,
        visual.action === 'climbDown'
          ? 1 - (motion.segmentFraction ?? 0)
          : (motion.segmentFraction ?? 0),
        this.clipSpec,
        clip,
        this.action.getEffectiveWeight(),
      );
    }
    this.gaitSupport.apply(this.mixer.time, this.action.time, (motion?.speed ?? 0) * TILE_METRES);
    this.gestureSupport.apply(this.mixer.time, this.action.time, this.action.timeScale);
    this.bridgeGrip.apply();
    const remainingYaw = shortestAngleDelta(this.yaw.value, visual.yaw);
    if (stationaryTurn && !this.bridge) {
      if (this.turnPivot.pivoting) {
        if (Math.abs(remainingYaw) <= PIVOT_END_RADIANS) {
          this.turnPivot.end();
        } else {
          this.turnPivot.apply(remainingYaw);
        }
      } else if (Math.abs(remainingYaw) >= PIVOT_MIN_TURN_RADIANS) {
        this.turnPivot.begin(remainingYaw);
        this.turnPivot.apply(remainingYaw);
      }
    } else {
      this.turnPivot.end();
    }
    this.poseCloth(Math.min(delta, MAX_FRAME_DELTA_SECONDS));
    this.proneArmSupport.apply(this.mixer.time);
    this.patientFit.apply(
      visual.posture === 'prone' ? visual.cue : undefined,
      this.action.time,
      clip.duration,
      this.contactActor,
      now / 1000,
    );
    const attached = this.attachedEquipment,
      freeGuard = !attached.some(
        (item) => required(this.equipmentMetadata.get(item)).hand === 'handLeft',
      );
    const meleeWeapon = attached.find(
      (item) =>
        required(this.equipmentMetadata.get(item)).hand === 'handRight' &&
        (this.itemSpec(required(this.equipmentMetadata.get(item)).itemId)?.category === 'sabre' ||
          (freeGuard &&
            ['pistol', 'rifle'].includes(
              this.itemSpec(required(this.equipmentMetadata.get(item)).itemId)?.category ?? '',
            ))),
    );
    this.meleeFit.apply(
      visual.cue,
      clip,
      this.clipSpec,
      meleeWeapon,
      this.action.time,
      this.contactActor,
    );
    this.stanceSupport.apply(
      this.clipSpec,
      attached.find(
        (item) => required(this.equipmentMetadata.get(item)).hand === 'handRight' && item.visible,
      ),
      frameDelta,
    );
    this.placeEquipment(this.action.time);
    this.timedProps(this.action.time);
    if (this.horse && this.horseMixer) {
      const visibility = this.clipSpec.horseVisibility;
      if (visibility) {
        this.horse.visible =
          this.action.time >= visibility.start && this.action.time <= visibility.end;
      }
      if (this.horseAction) {
        const horseSpec = this.asset.manifest.horse?.clips?.find(
            (clip) => clip.name === this.horseClip,
          ),
          horseTime = sampleAnimationTime({
            clip: {
              duration: this.horseAction.getClip().duration,
              loop: true,
              ...(horseSpec?.locomotionSpeed !== undefined
                ? { locomotionSpeed: horseSpec.locomotionSpeed }
                : {}),
            },
            action: visual.action,
            ...(clipMotion ? { motion: clipMotion } : {}),
            now,
          });
        this.horseAction.timeScale = idlePaused ? 0 : horseTime.rate;
        if (horseTime.time !== undefined) {
          this.horseAction.time = horseTime.time;
        }
      }
      this.horseMixer.update(Math.min(delta, MAX_FRAME_DELTA_SECONDS));
      const saddleSpec = this.asset.manifest.horse?.saddle;
      const socket = saddleSpec && this.horse.getObjectByName(saddleSpec.node);
      // Read the animated saddle in actor-local space, after the horse mixer.
      this.root.updateMatrixWorld(true);
      const saddle = socket
        ? this.root.worldToLocal(socket.getWorldPosition(this.saddlePosition)).toArray()
        : saddleSpec?.position;
      this.placeRider(saddle);
    }
  }
  contactNativePose() {
    return this.action
      ? {
          clip: this.action.getClip(),
          time: this.action.time,
          weight: this.action.getEffectiveWeight(),
        }
      : undefined;
  }
  prewarmContact() {
    if (!this.action || !this.clipSpec) {
      return;
    }
    const careVisual = this.visual,
      careStock = this.attachedEquipment.find(
        (item) => required(this.equipmentMetadata.get(item)).itemId === 'medkits',
      );
    this.patientFit.prewarm(
      careVisual.selected && !careVisual.cue && !careVisual.motion?.moving
        ? careVisual.careWarm
        : undefined,
      careStock,
      this.socket('hipLeft'),
      this.contactActor,
    );
    const visual = this.visual,
      attached = this.attachedEquipment,
      freeGuard = !attached.some(
        (item) => required(this.equipmentMetadata.get(item)).hand === 'handLeft',
      ),
      gun = freeGuard
        ? attached.find(
            (item) =>
              required(this.equipmentMetadata.get(item)).hand === 'handRight' &&
              this.itemSpec(required(this.equipmentMetadata.get(item)).itemId)?.category ===
                'rifle',
          )
        : undefined;
    if (
      !visual.contactWarm ||
      visual.cue ||
      visual.motion?.moving ||
      visual.posture !== 'standing' ||
      visual.mounted ||
      !visual.selected
    ) {
      this.meleeFit.prewarm(
        undefined,
        required(this.action).getClip(),
        this.clipSpec,
        undefined,
        this.contactActor,
      );
      return;
    }
    const bound = boundClip(
      this.asset.clips,
      this.asset.animation.animations,
      'stand.butt.long-gun',
    );
    this.meleeFit.prewarm(visual.contactWarm, bound.clip, bound.spec, gun, this.contactActor);
  }
  bodyAnchor(nativeHeight: number) {
    if (!Number.isFinite(nativeHeight)) {
      return null;
    }
    const relative = nativeHeight - this.visual.position[1];
    const parts = ['head', 'torso', 'legs']
      .filter((part) => Number.isFinite(this.visual.bodyHeights[part]))
      .sort(
        (a, b) =>
          Math.abs(required(this.visual.bodyHeights[a]) - relative) -
          Math.abs(required(this.visual.bodyHeights[b]) - relative),
      );
    const part = parts[0];
    if (part === 'head') {
      return this.anchor('head');
    }
    if (part === 'torso') {
      return this.anchor('chest') ?? this.anchor('spine');
    }
    if (part === 'legs') {
      const hips = this.anchor('hips'),
        left = this.anchor('footLeft'),
        right = this.anchor('footRight');
      return hips && left && right ? left.add(right).multiplyScalar(0.5).lerp(hips, 0.5) : null;
    }
    return null;
  }
  anchor(role: string, shotHand?: HandRole) {
    const hand = shotHand ?? this.actionHand,
      held = this.visual.items.find((item) => item.socket === hand),
      spec = held && this.itemSpec(held.id);
    const instance = this.attachedEquipment.find(
      (item) => required(this.equipmentMetadata.get(item)).hand === hand,
    );
    const node =
      role === 'muzzle' && spec?.muzzle
        ? instance?.getObjectByName(spec.muzzle)
        : this.socket(role);
    return node?.getWorldPosition(new Vector3()) ?? null;
  }
  dispose() {
    this.releaseBridge();
    this.pendingBridge = undefined;
    this.bridgeGrip.dispose();
    this.turnPivot.dispose();
    this.patientFit.dispose();
    this.proneArmSupport.dispose();
    this.gestureSupport.dispose();
    this.gaitSupport.dispose();
    this.meleeFit.dispose();
    this.stanceSupport.dispose();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.horseMixer?.stopAllAction();
    if (this.horse) {
      this.horseMixer?.uncacheRoot(this.horse);
    }
    const skeletons = new Set<Skeleton>();
    this.root.traverse((node) => {
      if (isSkinnedMesh(node)) {
        skeletons.add(node.skeleton);
      }
    });
    for (const skeleton of skeletons) {
      skeleton.dispose();
    }
    for (const material of this.ownedMaterials) {
      material.dispose();
    }
    this.ownedMaterials.clear();
    this.root.removeFromParent();
  }
}
