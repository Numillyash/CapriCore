// SPDX-License-Identifier: GPL-3.0-only
import { configureSantaHat, santaPoster, SantaTexture, watchSantaHat } from './new-year/santa.mjs';
import {
  boltOnlyFrames,
  draw,
  fps,
  frames,
  arrivalStart,
  lightningFrameAt,
  prepareTeleportMotion,
  teleportBackingSize,
  teleportViewport,
} from './avatar-teleport-motion.mjs';
import { TELEPORT_LIGHTNING_DEFAULTS, teleportTravelTime } from './teleport-effects.mjs';
import {
  drawSandevistan,
  prepareSandevistan,
  sandevistanStamps,
  sandevistanViewport,
} from './sandevistan-motion.mjs';
import {
  drawJohnnyTeleport,
  johnnyTeleportSprite,
  johnnyTeleportStage,
  johnnyTeleportViewport,
  loadTeleportFrame,
  prepareJohnnyTeleport,
} from './johnny-teleport-motion.mjs';
import { AvatarHeadpat } from './avatar-headpat.mjs';
import { johnnyDesktopSeat } from './johnny-desktop-seats.mjs';
import { AvatarTapReaction } from './avatar-tap-reaction.mjs';
import { CharacterMesh } from './character-mesh.mjs';
import { playAvatarObservation } from './avatar-observation.mjs';
import { AvatarWave } from './avatar-wave.mjs';
import { isMannequinArt, mannequinFaceLayout } from './mannequin-face.mjs';
import { useMannequinGeometry } from '../avatar-mannequin-geometry.mjs';
import { ART_KEY, artKeyForImage, artKeyFromUrl, withArtKey } from './avatar-colors.mjs';
import { AvatarSurfacePerformance } from './avatar-surface-performance.mjs';
import { cameraBreathScale, CameraFramePublisher, cameraPoseMotion } from './call-camera-frame.mjs';
import { showAvatarTapEffect } from './avatar-tap-effect.mjs';
import { ReplyPages } from './reply-pages.mjs';
import { createBillIdle, paintBillIdle } from './bill-idle.mjs';
import { billPreviewBurst, billMotionAllowed, billArmMask, billRageArt, billMood, billGlitchMood, billGlitchSequence, drawBillLid, billFeatures, billFracture, billBurst, billFrame, billStep } from './bill-visuals.mjs';
import { billArt, billIdleAllowed, billBadgeY, billEye, billPoseFilter, billSeat, billSeatScale } from '../bill-layout.mjs';
import { detachedReplyLayout } from './detached-reply-layout.mjs';
import { replyBubbleOutline } from './reply-bubble-outline.mjs';
import { AvatarMouthLayer, avatarPoseLandmarks, meshMouthAperture } from './avatar-mouth.mjs';
import { faceAnimations, faceFrames } from './avatar-face-expressions.mjs';
import {
  avatarFacePose,
  avatarFaceState,
  composeAvatarFace,
  loadAvatarFaceRig,
} from './avatar-face-rig.mjs';
import { AvatarDragTether } from './avatar-drag-tether.mjs';
import { applyInterfaceTheme } from './interface-theme.mjs';
import { guitarMusicActive, musicAnimationReady, musicBreathingTempo } from './music-listening-settings.mjs';
import { SIGNAL_STATES } from './presence-model.mjs';
import { avatarGripPose, avatarGripSwing } from '../avatar-grip-rig.mjs';
import { avatarSeatHinge, avatarSeatSwing } from '../avatar-body-regions.mjs';
import { avatarPoseSegments, avatarPoseSwing } from '../avatar-pose-motion.mjs';
import { musicRig, syncSleepBreathing } from './music-beat-motion.mjs';
import {
  MusicAnimation,
  MusicPoseLayer,
  MusicNotesLayer,
  MUSIC_NOTE_ASSETS,
  MUSIC_POSES,
} from './music-animation.mjs';

const effect = document.getElementById('teleport-effect');
const effectInterval = 1000 / 60;
const trailInterval = 1000 / 30;
const parked = document.getElementById('parked-avatar');
const parkedImage = parked.querySelector('img');
let characterMesh, meshMode = 'idle', meshSpeaking = false;
let meshSeat = null;
let character3dEnabled = true;
let character3dSoftware = false;
let meshPoseEffects = TELEPORT_LIGHTNING_DEFAULTS;
const stage = parked.querySelector('.avatar-pose-stage');
const portrait = parked.querySelector('.avatar-portrait');
const gripBehind = parked.querySelector('[data-layer="behind"]');
const gripFront = parked.querySelector('[data-layer="front"]');
const seatShins = parked.querySelector('.avatar-seat-shins');
const SVG = 'http://www.w3.org/2000/svg';
function svgNode(name, attributes) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}
const poseMotion = svgNode('svg', { class: 'avatar-pose-motion', viewBox: '0 0 1254 1254' });
stage.append(poseMotion);
const hud = document.getElementById('avatar-hud');
const status = document.getElementById('avatar-status');
const reply = document.getElementById('avatar-reply');
const replyText = document.getElementById('avatar-reply-text');
const replySurface = document.getElementById('avatar-reply-surface');
const replyOutline = replySurface.querySelector('path');
let replySurfaceKey;
function drawReplySurface(bubble, faceX, faceY, anchorX) {
  const tailLength = document.body.dataset.presentation === 'dialogue' ? 0 : 16;
  const targetX = faceX - bubble.x,
    targetY = faceY - bubble.y;
  const localAnchorX = Number.isFinite(anchorX) ? anchorX - bubble.x : targetX;
  const key = [bubble.width, bubble.height, targetX, targetY, tailLength, localAnchorX]
    .map((n) => n.toFixed(3))
    .join(',');
  if (key === replySurfaceKey) return;
  replySurfaceKey = key;
  const outline = replyBubbleOutline({
    width: bubble.width,
    height: bubble.height,
    targetX,
    targetY,
    tailLength,
    anchorX: localAnchorX,
  });
  replySurface.setAttribute('viewBox', `0 0 ${bubble.width} ${bubble.height}`);
  replyOutline.setAttribute('d', outline.path);
  replySurface.dataset.tailSide = outline.side ?? '';
  for (const part of ['base', 'tip'])
    for (const axis of ['x', 'y'])
      replySurface.dataset[part + axis.toUpperCase()] = outline[part]
        ? String(outline[part][axis])
        : '';
}
const replyToggle = document.getElementById('avatar-reply-toggle');
const replyReplay = document.getElementById('avatar-reply-replay');
const replyNavigation = document.getElementById('avatar-reply-controls');
const replyPrevious = document.getElementById('avatar-reply-previous');
const replyNext = document.getElementById('avatar-reply-next');
const replyPosition = document.getElementById('avatar-reply-position');
const replyPages = new ReplyPages();
const replyMeasure = document.createElement('canvas').getContext('2d');
let replySnapshot,
  replyLayoutWidth = -1,
  replyDirty = false;
let replyFontRevision = 0;
const mouth = new AvatarMouthLayer(parkedImage, { onReady: redrawMouth });
const tether = new AvatarDragTether();
const pat = new AvatarHeadpat(document.body, redrawMouth);
const tapReaction = new AvatarTapReaction();
let tapReactionTimer;
const context = effect.getContext('2d', { alpha: true });
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const defaultAnchor = { x: 627 / 1254, y: 1166 / 1254 };
const spriteAddress = /^capri:\/\/desktop\/(?:sprite\.png|sprites\/[a-z0-9_-]+\.png|characters\/[a-z0-9-]+\/[a-z0-9_.-]+\/sprite-[a-z0-9_-]+\.png)(?:\?c=[a-f0-9]{18})?$/i;
const perchSprite = /\/(?:sprite-)?desktop-perch(?:-[a-z]+)?\.png(?:\?|$)/;
const decodedFrames = new Map();
let artKey = '';

let prepared;
let flight;
const teleportTrails = new Set();
let spritePromise;
let spriteUrl;
let spriteTintColor;
let parkedPoint;
let parkedAnchor;
let frameRequest;
let placementFrame = 0,
  placementPending,
  placementOrigin,
  placementRevision = 0,
  hudPlacement,
  heartPlacement;
let gripPose;
let rasterPose;
let movingLimbs = [];
let motionFrame = 0;
let lastSwing;
let blinkTimer;
let faceFrame = 0;
let desktopExpression = null;
let desktopClip = null;
let desktopBlink = null;
let mouthShape = 'closed';
let music = {
  enabled: false,
  hearingMusic: false,
  energy: 0.5,
  tempo: 0,
  notes: true,
  motion: true,
};
let musicFrame = 0,
  musicNotes,
  musicDragging = false,
  cameraMusic = null;
const musicAnimation = new MusicAnimation();
const beatBody = new MusicPoseLayer();
let sleeping = false;
let billPowerAllowed = false;
const wave = new AvatarWave(parked, {
  canPlay: () => !parked.hidden && document.body.dataset.presentation !== 'dialogue',
  getArtKey: () => artKeyForImage(parkedImage),
  isMannequin: () => isMannequinArt(parkedImage.src),
  onChange: ensureMusicAnimation,
});
const surface = new AvatarSurfacePerformance(stage, {
  canPlay: () =>
    !parked.hidden &&
    !sleeping &&
    !musicDragging &&
    !wave.run &&
    !document.hidden &&
    !motionPreference.matches &&
    document.body.dataset.presentation !== 'dialogue',
  onChange() {
    animatePose();
    scheduleBlink();
    redrawMouth();
    ensureMusicAnimation();
  },
});
window.addEventListener('pagehide', () => {
  clearTimeout(tapReactionTimer);
  clearFracture();
  characterMesh?.dispose();
  surface.dispose();
  beatBody.clear();
  mouth.dispose();
  decodedFrames.clear();
}, { once: true });
const cameraApi = globalThis.capriAvatarCamera;
if (cameraApi) {
  const cameraPublisher = new CameraFramePublisher({
    image: () => {
      if (parked.hidden || document.body.dataset.presentation === 'dialogue') return null;
      if (characterMesh && !characterMesh.canvas.hidden) return characterMesh.cameraImage();
      if (!surface.canvas.hidden) return surface.canvas;
      if (wave.image) return wave.image;
      const source = mouth.image(parkedImage);
      const body = beatBody.image(source, cameraMusic);
      return body === source && displayedRig() === 'capri'
        ? cameraHat.compose(source, frameIdFor(parkedImage.src))
        : body;
    },
    breathScale: () => cameraBreathScale(parkedImage, parked.dataset.poseFrame === 'pose-sleep'),
    poseMotion: (image) =>
      poseMotion.hasAttribute('data-active') &&
      (image === mouth.image(parkedImage) || image === cameraHat.canvas)
        ? cameraPoseMotion(parked.dataset.poseFrame, Date.now(), displayedRig())
        : null,
    send: cameraApi.publishFrame,
    sendPreview: cameraApi.publishPreview,
    loadBackground: cameraApi.backgroundImage,
  });
  const unsubscribeCamera = cameraApi.onState(({ state, preview }) => {
    cameraPublisher.setState(state);
    cameraPublisher.setPreview(preview);
  });
  window.addEventListener('pagehide', () => {
    unsubscribeCamera();
    cameraPublisher.stop();
  }, { once: true });
}
let replyTurn = '',
  replyCollapsed = false,
  replyNear = false,
  replyEdge;
let replyLabels = { show: 'Show reply', hide: 'Hide reply' };

function paintFace(now) {
  faceFrame = 0;
  if (document.body.dataset.presentation === 'dialogue' || parked.hidden || document.hidden) return;
  if (characterMesh) return;
  const frameId = frameIdFor(parkedImage.src);
  const tapFace = !sleeping ? tapReaction.face(now, motionPreference.matches) : null;
  const idleClip = [desktopClip, desktopBlink].find(
    (item) => item && now - item.start < faceAnimations[item.id].duration,
  );
  const clip = tapFace
    ? (tapFace.clip ?? (idleClip?.id === 'blink' ? idleClip : null))
    : idleClip;
  const running =
    clip && displayedFacePose(frameId) && !sleeping && !surface.active && !wave.image && !motionPreference.matches &&
    (tapFace || !pat.expression);
  const expression = sleeping ? 'idle-blink_closed' : (tapFace?.expression ?? pat.expression ?? desktopExpression);
  if (billArt(parkedImage.src)) alignBill(parkedImage.src);
  mouth.update(
    parkedImage,
    sleeping ? 'closed' : mouthShape,
    frameId,
    expression,
    running ? clip : null,
    now,
  );
  if (running) faceFrame = requestAnimationFrame(paintFace);
}

function redrawMouth() {
  if (!faceFrame) paintFace(performance.now());
  ensureMusicAnimation();
}

function setFace({ expression, clip, startedAt } = {}) {
  if (
    (expression !== null && !Object.hasOwn(faceFrames, expression)) ||
    (clip !== null && !Object.hasOwn(faceAnimations, clip)) ||
    !Number.isSafeInteger(startedAt)
  )
    return false;
  desktopExpression = expression;
  desktopClip = clip ? { id: clip, start: performance.now() - (Date.now() - startedAt) } : null;
  redrawMouth();
  return true;
}

function setMusic(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (value.autoBpm !== undefined && typeof value.autoBpm !== 'boolean') ||
    (value.musicMood != null && !['calm', 'active'].includes(value.musicMood)) ||
    ['enabled', 'hearingMusic', 'notes', 'motion'].some((key) => typeof value[key] !== 'boolean') ||
    !Number.isFinite(value.energy) ||
    value.energy < 0 ||
    value.energy > 1 ||
    !Number.isFinite(value.tempo) ||
    (value.tempo !== 0 && value.tempo < 40) ||
    value.tempo > 240 ||
    (value.tempoConfidence !== undefined &&
      (!Number.isFinite(value.tempoConfidence) ||
        value.tempoConfidence < 0 ||
        value.tempoConfidence > 1)) ||
    (value.beatAt !== undefined && (!Number.isFinite(value.beatAt) || value.beatAt < 0))
  )
    return false;
  music = {
    enabled: value.enabled,
    hearingMusic: value.hearingMusic,
    notes: value.notes,
    motion: value.motion,
    autoBpm: value.autoBpm !== false,
    musicMood: value.musicMood ?? null,
    energy: value.energy,
    tempo: value.tempo,
    tempoConfidence: value.tempoConfidence ?? (value.tempo ? 1 : 0),
    beatAt: value.beatAt ?? 0,
  };
  ensureMusicAnimation();
  return true;
}

function ensureMusicAnimation() {
  if (characterMesh) return;
  if (document.body.dataset.presentation === 'dialogue') return;
  if (!musicFrame) musicFrame = requestAnimationFrame(animateMusic);
}

function animateMusic(now) {
  musicFrame = 0;
  const id = frameIdFor(parkedImage.src),
    pose = musicRig(id);
  const reduced = motionPreference.matches;
  if (id === 'pose-sleep') {
    cameraMusic = null;
    musicAnimation.reset();
    stage.removeAttribute('data-beat-body');
    musicNotes?.clear();
    syncSleepBreathing(parkedImage, musicBreathingTempo(music));
    return;
  }
  const allowed = Boolean(
    pose &&
      tapReaction.level !== 3 &&
      musicAnimationReady(music) &&
      !sleeping &&
      !wave.image &&
      !surface.active &&
      !parked.hidden &&
      !document.hidden &&
      !musicDragging &&
      !pat.expression,
  );
  if (!pose) musicAnimation.reset();
  let state = musicAnimation.sample(now, {
    active: allowed,
    strength: music.energy,
    autoBpm: music.autoBpm !== false,
    tempo: music.tempo,
    tempoConfidence: music.tempoConfidence,
    beatAt: music.beatAt,
    reduced,
    frameId: id,
  });
  if (displayedRig() === 'mannequin')
    state = {
      ...state,
      mannequin: true,
      channels: null,
      ...(parkedAnchor && { anchor: { x: parkedAnchor.x * 1254, y: parkedAnchor.y * 1254 } }),
    };
  cameraMusic = allowed && music.motion ? state : null;
  let showBody = false;
  if (
    pose &&
    music.motion &&
    state.active &&
    !gripPose &&
    !surface.active &&
    !sleeping &&
    !pat.expression &&
    !wave.image &&
    !musicDragging &&
    !parked.hidden &&
    !document.hidden &&
    parkedImage.complete &&
    parkedImage.naturalWidth
  ) {
    const source = mouth.image(parkedImage);
    const body = beatBody.image(source, state);
    if (body !== source) {
      if (stage.lastElementChild !== body) {
        stage.querySelector('.avatar-beat-body')?.remove();
        body.className = 'avatar-beat-body';
        stage.append(body);
      }
      showBody = true;
    }
  }
  stage.toggleAttribute('data-beat-body', showBody);
  if (
    !music.notes ||
    reduced ||
    !pose ||
    !music.enabled ||
    sleeping ||
    wave.image ||
    surface.active ||
    parked.hidden ||
    document.hidden ||
    musicDragging
  )
    state.notes = [];
  if (state.notes.length) musicNotes ??= new MusicNotesLayer(document.body, MUSIC_NOTE_ASSETS);
  musicNotes?.update(state, {
    rect: parked.getBoundingClientRect(),
    clip: { x: 0, y: 0, width: innerWidth, height: innerHeight },
  });
  if (
    !reduced &&
    !document.hidden &&
    pose &&
    !parked.hidden &&
    (music.motion || music.notes) &&
    (allowed || state.active)
  )
    ensureMusicAnimation();
}

function frameIdFor(url) {
  const id = /\/(?:sprite-)?([a-z0-9_-]+)\.png(?:\?|$)/i.exec(url)?.[1];
  return id === 'sprite' ? 'neutral' : (id ?? '');
}

const displayedRig = (url = parkedImage.src) => isMannequinArt(url) ? 'mannequin' : 'capri';
const displayedFacePose = (id) => displayedRig() === 'mannequin' ? mannequinFaceLayout(id) : avatarFacePose(id);

function setMouth(shape) {
  if (!['closed', 'small', 'round', 'wide'].includes(shape)) return false;
  mouthShape = shape;
  if (shape !== 'closed' && displayedFacePose(frameIdFor(parkedImage.src))) surface.stop();
  redrawMouth();
  return true;
}

parkedImage.addEventListener('load', redrawMouth);
const parkedHat = santaPoster(parkedImage, () =>
  !characterMesh && displayedRig() === 'capri' && frameIdFor(parkedImage.src));
const cameraHat = new SantaTexture();
parkedImage.addEventListener('load', parkedHat);
watchSantaHat(() => {
  spritePromise = undefined;
  parkedHat();
  ensureMusicAnimation();
});

function loadFrame(source, key = artKey) {
  const url = withArtKey(source, key);
  let loading = decodedFrames.get(url);
  decodedFrames.delete(url);
  if (!loading) {
    const image = new Image();
    image.src = url;
    loading = image.decode().then(() => image);
    loading.catch(() => {
      if (decodedFrames.get(url) === loading) decodedFrames.delete(url);
    });
  }
  decodedFrames.set(url, loading);
  if (decodedFrames.size > 12) decodedFrames.delete(decodedFrames.keys().next().value);
  return loading;
}

function loadSprite(url, tintColor) {
  url = withArtKey(url, artKey);
  if (url === spriteUrl && tintColor === spriteTintColor && spritePromise) return spritePromise;
  spriteUrl = url;
  spriteTintColor = tintColor;
  spritePromise = (async () => {
    const key = artKey;
    const image = await loadFrame(url, key);
    const id = frameIdFor(url);
    const pose = isMannequinArt(url) ? null : avatarFacePose(id);
    const rig = pose && pose !== 'neutral' && (await loadAvatarFaceRig(key).catch(() => null));
    const source = rig ? composeAvatarFace(image, rig(image, id), avatarFaceState(id)) : image;
    let art = new SantaTexture().compose(source, !isMannequinArt(url) && id);
    const filter = billPoseFilter(url);
    if (filter) {
      // Bake once per prepared sprite, not on every frame of the flight.
      const corrected = document.createElement('canvas');
      corrected.width = image.naturalWidth;
      corrected.height = image.naturalHeight;
      const ctx = corrected.getContext('2d');
      ctx.filter = filter;
      ctx.drawImage(art, 0, 0);
      art = corrected;
    }

    if (!tintColor) return { image, art };
    const tint = document.createElement('canvas');
    tint.width = image.naturalWidth;
    tint.height = image.naturalHeight;
    const ink = tint.getContext('2d');
    ink.drawImage(art, 0, 0);
    ink.globalCompositeOperation = 'source-in';
    ink.fillStyle = tintColor;
    ink.fillRect(0, 0, tint.width, tint.height);
    return { image, art, tint };
  })();
  return spritePromise;
}

function validPoint(point) {
  const clip = point?.clip;
  const focus = point?.focus;
  return (
    Number.isFinite(point?.x) &&
    Number.isFinite(point?.y) &&
    Number.isFinite(point?.scale) &&
    point.scale > 0 &&
    (!focus || (Number.isFinite(focus.x) && Number.isFinite(focus.y))) &&
    (!clip ||
      (Number.isFinite(clip.x) &&
        Number.isFinite(clip.y) &&
        Number.isFinite(clip.width) &&
        Number.isFinite(clip.height) &&
        clip.width > 0 &&
        clip.height > 0))
  );
}

function validAnchor(anchor) {
  return [anchor?.x, anchor?.y].every(
    (value) => Number.isFinite(value) && value >= 0 && value <= 1,
  );
}

async function prepare(message) {
  finishArrival();
  const { from, to, seed, anchor = defaultAnchor, arrival } = message;
  if (
    flight ||
    !validPoint(from) ||
    !validPoint(to) ||
    !Number.isInteger(seed) ||
    !validAnchor(anchor) ||
    !spriteAddress.test(message.spriteUrl) ||
    (arrival && (!validAnchor(arrival.anchor) || !spriteAddress.test(arrival.spriteUrl)))
  )
    return false;
  if (!setPresentation(message.presentation ?? 'character')) return false;
  character3dEnabled = message.character3dEnabled !== false;
  character3dSoftware = message.character3dSoftware === true;
  useMannequinGeometry(message.characterGeometry);
  const digital = message.presentation !== 'dialogue' && message.effects?.teleportStyle === 'digital';
  const next = { ...message, anchor };
  delete next.snapshot;
  prepared = next;
  const tintColor =
    digital || message.effects?.teleportStyle === 'sandevistan'
      ? null
      : (message.effects?.teleportColor ?? TELEPORT_LIGHTNING_DEFAULTS.teleportColor);
  const loading = loadSprite(message.spriteUrl, tintColor);
  try {
    const animateDigital = digital && !message.reduceMotion && !motionPreference.matches && context;
    if (
      character3dEnabled && animateDigital && johnnyTeleportSprite(message.spriteUrl) &&
      message.park !== false && !characterMesh
    ) {
      // Start loading the destination mesh early. The decoded sprite can carry
      // the handoff while the mesh finishes uploading on busy or slower systems.
      showPose(arrival?.spriteUrl ?? message.spriteUrl, arrival?.dock);
    }
    const arriving =
      arrival && message.park !== false && arrival.spriteUrl !== message.spriteUrl
        ? loadSprite(arrival.spriteUrl, tintColor)
        : loading;
    const [sprite, arrivalSprite] = await Promise.all([loading, arriving]);
    const snapshot = animateDigital ? await loadTeleportFrame(message.snapshot) : null;
    try {
      if (prepared !== next) return false;
      next.sprite = sprite;
      next.arrivalSprite = arrivalSprite;
      if (animateDigital) {
        next.johnny = prepareJohnnyTeleport(next, snapshot ?? sprite.art);
        if (arrivalSprite !== sprite)
          next.johnnyArrivalMotion = prepareJohnnyTeleport(next, arrivalSprite.art);
      }
    } finally {
      snapshot?.close();
    }
    return prepared === next;
  } catch {
    if (spritePromise === loading) spritePromise = undefined;
    if (prepared === next) prepared = undefined;
    return false;
  }
}

function position({ x, y, scale }, anchor) {
  return { left: x - anchor.x * scale, top: y - anchor.y * scale, scale };
}

function placeParked(point, anchor) {
  const { left, top, scale } = position(point, anchor);
  const clip = point.clip;
  const insets = clip && [
    clip.y - top,
    left + scale - clip.x - clip.width,
    top + scale - clip.y - clip.height,
    clip.x - left,
  ];
  Object.assign(parked.style, {
    transform: '',
    left: left + 'px',
    top: top + 'px',
    width: scale + 'px',
    height: scale + 'px',
    clipPath: insets
      ? 'inset(' + insets.map((value) => Math.max(0, value) + 'px').join(' ') + ')'
      : 'none',
  });
  parkedAnchor = anchor;
  placementOrigin = { ...point };
}

function cancelPlacement(revision) {
  if (Number.isSafeInteger(revision)) {
    if (revision < placementRevision) return false;
    placementRevision = revision;
  }
  cancelAnimationFrame(placementFrame);
  placementFrame = 0;
  placementPending = undefined;
  return true;
}

function flushPlacement() {
  const next = placementPending;
  placementPending = undefined;
  if (!next || parked.hidden || flight || !placementOrigin) return;
  if (pat.hearts && heartPlacement?.node !== pat.hearts)
    heartPlacement = { node: pat.hearts, x: parkedPoint.x, y: parkedPoint.y };
  parkedPoint = next.point;
  const dx = parkedPoint.x - placementOrigin.x,
    dy = parkedPoint.y - placementOrigin.y;
  const resized = parkedPoint.scale !== placementOrigin.scale;
  if (resized) placeParked(parkedPoint, parkedAnchor);
  else parked.style.transform = `translate3d(${dx}px,${dy}px,0)`;
  if (pat.hearts && heartPlacement?.node === pat.hearts)
    pat.hearts.style.transform = `translate3d(${parkedPoint.x - heartPlacement.x}px,${parkedPoint.y - heartPlacement.y}px,0)`;
  if (billArt(parkedImage.src)) alignBill(parkedImage.src);
  if (resized || (billArt(parkedImage.src) && hudPlacement)) {
    positionHud();
    return;
  }
  if (!hudPlacement) return;
  const base = hudPlacement;
  const moveX = parkedPoint.x - base.x,
    moveY = parkedPoint.y - base.y;
  const x = clamp(base.hud.x + moveX, 8, Math.max(8, innerWidth - 8 - base.hud.width));
  const y = clamp(base.hud.y + moveY, 8, Math.max(8, innerHeight - 8 - base.hud.height));
  const shiftX = x - base.hud.x,
    shiftY = y - base.hud.y;
  base.current = { x, y, width: base.hud.width, height: base.hud.height };
  hud.style.transform = `translate3d(${shiftX}px,${shiftY}px,0)`;
  if (!base.collapsed && base.bubble)
    drawReplySurface(
      base.bubble,
      base.faceX + moveX - shiftX,
      base.faceY + moveY - shiftY,
      base.tailAnchorX,
    );
  if (base.edge) {
    replyEdge = {
      ...base.edge,
      x: clamp(base.edge.x + shiftX, 0, innerWidth - base.edge.width),
      y: clamp(base.edge.y + shiftY, 0, innerHeight - base.edge.height),
    };
    replyToggle.style.transform = `translate3d(${replyEdge.x - base.edge.x}px,${replyEdge.y - base.edge.y}px,0)`;
  }
}

function setPlacement({ point, revision } = {}) {
  finishArrival();
  if (
    parked.hidden ||
    flight ||
    frameRequest ||
    !validPoint(point) ||
    !placementOrigin ||
    !Number.isSafeInteger(revision) ||
    revision <= placementRevision
  )
    return false;
  placementRevision = revision;
  placementPending = { point, revision };
  if (!placementFrame)
    placementFrame = requestAnimationFrame(() => {
      placementFrame = 0;
      flushPlacement();
    });
  return true;
}

function settlePlacement(revision) {
  finishArrival();
  if (revision !== placementRevision || parked.hidden || flight || frameRequest) return false;
  cancelAnimationFrame(placementFrame);
  placementFrame = 0;
  flushPlacement();
  positionHud();
  return parkedState();
}

const billIris = document.createElement('span');
const billPupil = document.createElement('span');
billIris.append(billPupil);
portrait.append(billIris);
billIris.hidden = true;
const nextBillGlitch = billGlitchSequence();
const billLid = document.createElement('canvas');
billLid.width = billLid.height = 224;
billLid.hidden = true;
Object.assign(billLid.style, {
  position: 'absolute', pointerEvents: 'none', width: 224 / 12.54 + '%', height: 224 / 12.54 + '%',
});
portrait.append(billLid);
let rageLayer;
let billCursor, fractureLayer, fractureTimer, lidMood, lidPose, activeVariant;
// The idle clock has no dependency on the signal/glitch settings.
const billIdle = createBillIdle();
let idleTimer, idleLayer;
function stopBillDance() {
  billIdle.reset();
  if (idleLayer && !idleLayer.hidden) {
    idleLayer.hidden = true;
    portrait.style.visibility = '';
  }
}
function scheduleBillIdle(url) {
  clearTimeout(idleTimer);
  stopBillDance();
  if (!billArt(url) || frameIdFor(url) !== 'neutral') return;
  const tick = () => {
    if (url !== parkedImage.src || !parkedImage.isConnected) return stopBillDance();
    const available = !document.hidden && !parked.hidden && billIdleAllowed(motionPreference.matches) &&
      document.body.dataset.presentation !== 'dialogue' && !sleeping && !meshSpeaking &&
      meshMode === 'idle' && !flight && !prepared && !musicDragging && !musicAnimationReady(music) &&
      !surface.active && !wave.image && !pat.expression && !tapReaction.active &&
      parkedImage.complete && parkedImage.naturalWidth > 0;
    const time = billIdle.sample(performance.now(), 'neutral', available, Boolean(activeVariant), billPowerAllowed);
    if (time !== null) {
      if (!idleLayer) {
        idleLayer = document.createElement('canvas');
        idleLayer.width = idleLayer.height = 512;
        Object.assign(idleLayer.style, {
          position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none',
          visibility: 'visible',
        });
        portrait.append(idleLayer);
      }
      const ctx = idleLayer.getContext('2d');
      ctx.clearRect(0, 0, 512, 512);
      paintBillIdle(ctx, parkedImage, time, 512);
      portrait.style.visibility = 'hidden';
      idleLayer.hidden = false;
    } else if (idleLayer && !idleLayer.hidden) {
      idleLayer.hidden = true;
      portrait.style.visibility = '';
    }
    idleTimer = setTimeout(tick, time === null ? 500 : 1000 / 30);
  };
  idleTimer = setTimeout(tick, 500);
}

function clearFracture() {
  clearTimeout(fractureTimer);
  billArmMask(parkedImage, false);
  if (fractureLayer) {
    fractureLayer.hidden = true;
    portrait.style.visibility = '';
  }
  if (activeVariant) {
    activeVariant = null;
    alignBill(parkedImage.src);
  }
}

const billCues = typeof BroadcastChannel === 'undefined' ? null :
  new BroadcastChannel('capri.bill.detachedCue.v1');
window.addEventListener('pagehide', () => billCues?.close(), { once: true });
function billGlitch({ timestamp, strength, billVariant, billOrder }) {
  if (!billVariant && (activeVariant || billIdle.playing)) return;
  if (billIdle.playing) stopBillDance();
  clearFracture();
  const url = parkedImage.src;
  if (!billArt(url) || !Number.isFinite(timestamp) || !(strength > 0)) return;
  if (sleeping || !billMotionAllowed(motionPreference.matches) || parked.hidden || frameIdFor(url) === 'pose-sleep') return;
  const pose = frameIdFor(url);
  const burst = billVariant
    ? billPreviewBurst(billVariant, Date.now(), strength, pose, billOrder)
    : billBurst(nextBillGlitch(pose), timestamp, strength, pose);
  if (!burst) return;
  const { variant } = burst;
  const tick = () => {
    const frame = billFrame(burst, Date.now(), pose);
    if (!frame || parked.hidden || sleeping || !billMotionAllowed(motionPreference.matches) || flight ||
        document.body.dataset.presentation === 'dialogue' || parkedImage.src !== url ||
        frameIdFor(url) === 'pose-sleep' || !parkedImage.complete || !parkedImage.naturalWidth)
      return clearFracture();
    if (!activeVariant) {
      activeVariant = variant;
      billCues?.postMessage({ variant, strength });
      billArmMask(parkedImage, variant === 'arms' && strength > .04, pose);
      alignBill(url);
    }
    if (!fractureLayer) {
      fractureLayer = document.createElement('canvas');
      fractureLayer.width = fractureLayer.height = 512;
      Object.assign(fractureLayer.style, {
        position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none',
      });
      portrait.append(fractureLayer);
    }
    const ctx = fractureLayer.getContext('2d');
    ctx.setTransform(512, 0, 0, 512, 0, 0);
    ctx.clearRect(0, 0, 1, 1);
    // A transformed silhouette replaces the whole portrait, including the gaze layers.
    const replace = billFracture(ctx, parkedImage, frame);
    portrait.style.visibility = replace ? 'hidden' : '';
    fractureLayer.style.visibility = replace ? 'visible' : '';
    fractureLayer.hidden = false;
    fractureTimer = setTimeout(tick, billStep);
  };
  tick();
}

function alignBill(url) {
  const bill = billArt(url);
  const id = frameIdFor(url);
  const floor = bill && id === 'pose-sit-floor' && Math.round(parkedAnchor?.y * 1254) === billSeat;
  portrait.style.scale = floor ? '1 ' + billSeatScale : '';
  portrait.style.transformOrigin = floor ? '50% ' + (billSeat / 1254 * 100) + '%' : '';
  const target = billCursor ?? { x: innerWidth / 2, y: innerHeight / 2 };
  const expression = tapReaction.face(performance.now(), motionPreference.matches)?.expression ??
    pat.expression ?? desktopExpression;
  const mood = bill && billGlitchMood(billMood(id, expression, meshMode, sleeping), activeVariant);
  parkedImage.style.filter = billPoseFilter(url);
  const eye = mood && parkedPoint && parkedAnchor && billEye(id, parkedPoint, parkedAnchor, target);
  const rage = eye && parkedImage.src === url ? billRageArt(parkedImage, mood, eye) : null;
  if (rageLayer !== rage) {
    rageLayer?.remove();
    rageLayer = rage;
    if (rage) {
      Object.assign(rage.style, {
        position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none',
      });
      portrait.insertBefore(rage, billIris);
    }
  }
  if (rage) billArmMask(rage, activeVariant === 'arms', id);
  billIris.hidden = !eye;
  billLid.hidden = !eye || !(mood.lid || mood.lower);
  if (!billLid.hidden && (lidMood !== mood || lidPose !== id)) {
    lidMood = mood;
    lidPose = id;
    const ctx = billLid.getContext('2d');
    ctx.clearRect(0, 0, 224, 224);
    ctx.save();
    ctx.translate(112, 112);
    drawBillLid(ctx, id, mood);
    ctx.restore();
    billLid.style.left = (eye.x - 112) / 12.54 + '%';
    billLid.style.top = (eye.y - 112) / 12.54 + '%';
    billLid.style.transform = 'rotate(' + eye.angle + 'deg)';
  }
  if (!eye) return;
  const { width: w, height: h, color, dx, dy, pupilHeight, tilt } = billFeatures(id, eye, mood);
  Object.assign(billIris.style, {
    position: 'absolute', pointerEvents: 'none', borderRadius: '50%',
    left: (eye.x - w / 2) / 12.54 + '%', top: (eye.y - h / 2) / 12.54 + '%',
    width: w / 12.54 + '%', height: h / 12.54 + '%',
    transform: 'rotate(' + eye.angle + 'deg)', background: color,
  });
  Object.assign(billPupil.style, {
    position: 'absolute', borderRadius: '50%', background: mood.pupil,
    width: mood.width / w * 100 + '%', height: pupilHeight / h * 100 + '%',
    left: 50 + dx / w * 100 + '%', top: 50 + dy / h * 100 + '%',
    transform: 'translate(-50%, -50%) rotate(' + tilt + 'deg)',
    transition: motionPreference.matches ? 'none' :
      'left 65ms linear, top 65ms linear, height 65ms linear, width 100ms, transform 100ms',
  });
}

function showPose(url, dock) {
  scheduleBillIdle(url);
  clearFracture();
  alignBill(url);
  if (johnnyTeleportSprite(url)) {
    const frameId = frameIdFor(url);
    meshSeat = johnnyDesktopSeat(frameId);
    if (character3dEnabled) {
      characterMesh ??= new CharacterMesh(parked.querySelector('.avatar-portrait'), () => ({
        visible: !parked.hidden && document.body.dataset.presentation !== 'dialogue',
        poseEffects: !parked.hidden && !prepared && !flight ? meshPoseEffects : null,
        seated: meshSeat?.clip,
        ambient: !sleeping && !musicDragging && tapReaction.level !== 3,
        tapReaction: sleeping ? null : tapReaction,
        mode: meshMode,
        music: tapReaction.level !== 3 && guitarMusicActive(music) && meshMode === 'idle'
          ? music : null,
        mouth: meshSpeaking ? meshMouthAperture(mouthShape) :
          meshMode === 'talk' ? .45 + .4 * Math.sin(performance.now() * .015) : 0,
      }), undefined, { floorGuitar: true, software: character3dSoftware });
    }
    rasterPose = gripPose = null;
    stage.removeAttribute('data-mirror');
    parked.dataset.dock = dock ?? '';
    parked.dataset.poseFrame = meshSeat ? frameId : '';
    return;
  }
  characterMesh?.dispose();
  characterMesh = null;
  meshSeat = null;
  const seated = perchSprite.test(url);
  if (seated && seatShins.dataset.source !== url) {
    seatShins.dataset.source = url;
    seatShins.style.backgroundImage = `url(${JSON.stringify(url)})`;
  }
  const name = seated ? 'seat' : (dock ?? '');
  const frameId = frameIdFor(url);
  const kind = displayedRig(url);
  const pose = avatarPoseLandmarks(frameId, kind);
  if (parked.dataset.dock === name && parked.dataset.poseFrame === (pose ? frameId : '')) {
    // The moving parts are cropped copies of the current frame, including its palette.
    if (pose)
      for (const { image } of movingLimbs)
        if (image.getAttribute('href') !== url) image.setAttribute('href', url);
    return;
  }
  parked.dataset.dock = name;
  parked.dataset.poseFrame = pose ? frameId : '';
  parked.toggleAttribute('data-legacy-seat', seated);
  lastSwing = undefined;
  rasterPose = pose;
  gripPose = pose || kind === 'mannequin' ? null : avatarGripPose(name);
  movingLimbs = [];
  poseMotion.replaceChildren();
  gripBehind.replaceChildren();
  gripFront.replaceChildren();
  parked.toggleAttribute('data-grip', Boolean(gripPose));
  stage.toggleAttribute('data-mirror', gripPose?.mirror === true);
  if (gripPose) {
    const { head, layers } = gripPose;
    portrait.style.transform = `translate(${(head.x / 1254) * 100}%, ${(head.y / 1254) * 100}%) scale(${head.scale})`;
    portrait.style.clipPath =
      'polygon(' +
      head.clip.map(([x, y]) => `${(x / 1254) * 100}% ${(y / 1254) * 100}%`).join(',') +
      ')';
    for (const { part, fill, points, behindHead, swing } of layers) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      node.setAttribute('data-part', part);
      node.setAttribute('points', points.map(([x, y]) => `${x},${y}`).join(' '));
      node.setAttribute('fill', fill);
      (behindHead ? gripBehind : gripFront).append(node);
      if (swing) movingLimbs.push({ node, swing });
    }
  } else {
    portrait.style.transform = '';
    portrait.style.clipPath = '';
  }
  if (pose) prepareRasterMotion(frameId, url);
  seatShins.style.setProperty(
    '--seat-shin-pivot',
    avatarSeatHinge.map((v) => `${v * 100}%`).join(' '),
  );
  drawPoseMotion();
}

function prepareRasterMotion(frameId, url) {
  const segments = avatarPoseSegments(frameId, displayedRig(url));
  if (!segments.length) return;
  const defs = svgNode('defs', {});
  const clip = svgNode('clipPath', {
    id: 'avatar-pose-static',
    clipPathUnits: 'objectBoundingBox',
  });
  let outline = 'M0 0H1V1H0Z';
  for (const [index, segment] of segments.entries()) {
    const {
      bounds: [left, top, right, bottom],
    } = segment;
    outline += `M${left / 1254} ${top / 1254}H${right / 1254}V${bottom / 1254}H${left / 1254}Z`;
    const id = `avatar-pose-limb-${index}`;
    const mask = svgNode('clipPath', { id });
    // A short overlap through the hinge covers subpixel antialiasing at the seam.
    mask.append(
      svgNode('rect', { x: left, y: top - 5, width: right - left, height: bottom - top + 5 }),
    );
    defs.append(mask);
    const limb = svgNode('g', {});
    const image = svgNode('image', {
      href: url,
      width: 1254,
      height: 1254,
      'clip-path': `url(#${id})`,
    });
    limb.append(image);
    poseMotion.append(limb);
    movingLimbs.push({ node: limb, segment, image });
  }
  clip.append(svgNode('path', { d: outline, 'clip-rule': 'evenodd' }));
  defs.prepend(clip);
  poseMotion.prepend(defs);
}

function drawPoseMotion() {
  const now = Date.now();
  if (rasterPose) {
    const moving = !parked.hidden && !motionPreference.matches && movingLimbs.length > 0;
    poseMotion.toggleAttribute('data-active', moving);
    portrait.style.clipPath = moving ? 'url(#avatar-pose-static)' : '';
    for (const { node, segment } of movingLimbs) {
      const [x, y] = segment.pivot;
      const swing = moving ? avatarPoseSwing(now, segment) : 0;
      node.setAttribute('transform', `rotate(${swing} ${x} ${y})`);
    }
    return;
  }
  const seated = parked.hasAttribute('data-legacy-seat');
  const swing = motionPreference.matches
    ? 0
    : seated
      ? avatarSeatSwing(now)
      : avatarGripSwing(now, parked.dataset.dock);
  if (lastSwing === swing) return;
  lastSwing = swing;
  if (seated) seatShins.style.setProperty('--seat-shin-angle', `${swing}deg`);
  for (const {
    node,
    swing: [x, y, direction],
  } of movingLimbs)
    node.setAttribute('transform', `rotate(${swing * direction} ${x} ${y})`);
}

function animatePose() {
  clearTimeout(motionFrame);
  if (surface.active || document.body.dataset.presentation === 'dialogue') return;
  motionFrame = 0;
  drawPoseMotion();
  if (
    !parked.hidden &&
    !motionPreference.matches &&
    (movingLimbs.length || parked.hasAttribute('data-legacy-seat'))
  )
    motionFrame = setTimeout(animatePose, 1000 / 12);
}

function scheduleBlink() {
  clearTimeout(blinkTimer);
  if (document.body.dataset.presentation === 'dialogue') return;
  if (
    parked.hidden ||
    surface.active ||
    !displayedFacePose(frameIdFor(parkedImage.src)) ||
    sleeping ||
    motionPreference.matches ||
    Object.hasOwn(MUSIC_POSES, frameIdFor(parkedImage.src))
  )
    return;
  blinkTimer = setTimeout(
    () => {
      if (!pat.expression && !pat.hearts && !wave.image && !document.hidden) {
        desktopBlink = { id: 'blink', start: performance.now() };
        redrawMouth();
      }
      scheduleBlink();
    },
    3300 + Math.random() * 2200,
  );
}

motionPreference.addEventListener('change', () => {
  if (motionPreference.matches) surface.stop();
  animatePose();
  scheduleBlink();
  ensureMusicAnimation();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) surface.stop();
  else redrawMouth();
  ensureMusicAnimation();
});

function parkedState() {
  return { ...replyState(), reducedMotion: motionPreference.matches };
}

async function park({
  point, anchor, url, dock, characterGeometry, character3dEnabled: meshEnabled,
  character3dSoftware: meshSoftware,
} = {}) {
  finishArrival();
  if (flight || !validPoint(point) || !validAnchor(anchor) || !spriteAddress.test(url))
    return false;
  cancelPlacement();
  character3dEnabled = meshEnabled !== false;
  character3dSoftware = meshSoftware === true;
  useMannequinGeometry(characterGeometry);
  const image = await loadFrame(url);
  surface.stop();
  parkedPoint = point;
  placeParked(point, anchor);
  parkedImage.src = image.src;
  showPose(image.src, dock);
  parked.hidden = false;
  redrawMouth();
  animatePose();
  scheduleBlink();
  showHud();
  return parkedState();
}

async function setFrame(value) {
  finishArrival();
  const {
    url,
    anchor = parkedAnchor,
    point,
    dock,
  } = typeof value === 'string' ? { url: value } : (value ?? {});
  if (
    parked.hidden ||
    typeof url !== 'string' ||
    !spriteAddress.test(url) ||
    !validAnchor(anchor) ||
    (point !== undefined && !validPoint(point))
  )
    return false;
  cancelPlacement();
  const request = (frameRequest = { url, anchor, point, dock });
  try {
    const image = await loadFrame(url);
    if (request !== frameRequest) return false;
    const frameId = frameIdFor(url);
    const pose = johnnyTeleportSprite(url)
      ? johnnyDesktopSeat(frameId)
      : avatarPoseLandmarks(frameId, displayedRig(url));
    const poseChanged =
      parked.dataset.dock !== (perchSprite.test(url) ? 'seat' : (dock ?? '')) ||
      parked.dataset.poseFrame !== (pose ? frameId : '');
    const moved =
      point &&
      (point.x !== parkedPoint.x || point.y !== parkedPoint.y || point.scale !== parkedPoint.scale);
    const placementChanged = point || parkedAnchor.x !== anchor.x || parkedAnchor.y !== anchor.y;
    if (poseChanged || moved) pat.clear();
    if (parkedImage.src !== image.src) {
      surface.stop();
      parkedImage.src = image.src;
    }
    if (placementChanged) {
      parkedPoint = point ?? parkedPoint;
      placeParked(parkedPoint, anchor);
    }
    showPose(image.src, dock);
    if (poseChanged) {
      animatePose();
      scheduleBlink();
      if (!motionPreference.matches && rasterPose) {
        stage.getAnimations().forEach((animation) => animation.cancel());
        stage.animate([{ filter: 'brightness(1.27) saturate(1.1)' }, { filter: 'none' }], {
          duration: 145,
          easing: 'ease-out',
        });
      }
    }
    if (poseChanged || placementChanged) positionHud();
    ensureMusicAnimation();
    return parkedState();
  } catch {
    return false;
  } finally {
    if (frameRequest === request) frameRequest = undefined;
  }
}

function setArtKey(key) {
  if (key !== '' && !ART_KEY.test(key)) return false;
  if (key === artKey) return true;
  artKey = key;
  spritePromise = undefined;
  wave.stop();
  surface.stop();
  if (!parked.hidden && !flight)
    void setFrame(frameRequest ?? { url: parkedImage.src, dock: parked.dataset.dock });
  return true;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function positionHud() {
  if (parked.hidden || (status.hidden && reply.hidden && !replyCollapsed)) {
    hudPlacement = undefined;
    return;
  }
  flushPlacement();
  hud.style.transform = '';
  replyToggle.style.transform = '';
  const { left, top, scale } = position(parkedPoint, parkedAnchor);
  // Face and crown landmarks on each registered sprite canvas.
  const perched = perchSprite.test(parkedImage.src);
  const head = gripPose?.head ?? { x: 0, y: 0, scale: 1 };
  const focusX = meshSeat?.head.x ?? rasterPose?.face[0] ?? head.x + (perched ? 649 : 642) * head.scale;
  const focusY = meshSeat?.head.y ?? rasterPose?.face[1] ?? head.y + (perched ? 488 : 394) * head.scale;
  const crown = meshSeat?.head.crown ?? rasterPose?.crown ?? head.y + (perched ? 195 : 112) * head.scale;
  const faceX = left + ((gripPose?.mirror ? 1254 - focusX : focusX) / 1254) * scale;
  const faceY = top + (focusY / 1254) * scale;
  const bill = billArt(parkedImage.src);
  const crownY = top + (bill ? 0.09 : crown / 1254) * scale;
  const hasReply = Boolean(replySnapshot?.text.trim());
  const wasHidden = reply.hidden;
  status.style.width = 'max-content';
  status.style.maxWidth = Math.min(344, innerWidth - 16) + 'px';
  const badge = {
    width: status.hidden ? 0 : status.offsetWidth,
    height: status.hidden ? 0 : status.offsetHeight,
  };
  let layout;
  if (hasReply) {
    // Measure the actual next reply even while collapsed. Opening must not flip
    // the tab to another side or reserve an invisible full-width hit region.
    reply.hidden = false;
    reply.style.width = Math.min(344, innerWidth - 16) + 'px';
    renderReply();
    const measure = () =>
      detachedReplyLayout({
        width: innerWidth,
        height: innerHeight,
        faceX,
        faceY,
        crownY,
        scale,
        badge,
        reply: { width: reply.offsetWidth, height: reply.offsetHeight },
        collapsed: replyCollapsed,
        inverted: rasterPose?.inverted === true,
        ...(bill && { silhouetteBottom: top + scale * 0.91 }),
      });
    layout = measure();
    if (Math.abs(layout.reply.width - reply.offsetWidth) > 0.5) {
      reply.style.width = layout.reply.width + 'px';
      renderReply();
      layout = measure();
    }
    reply.hidden = wasHidden;
  } else {
    const x = clamp(faceX - badge.width / 2, 8, innerWidth - 8 - badge.width);
    const y = bill ? billBadgeY(top, scale, badge.height, innerHeight)
      : clamp(crownY - 16 - badge.height, 8, innerHeight - 8 - badge.height);
    layout = { badge: { x, y, ...badge }, hud: { x, y, ...badge } };
  }
  const { hud: box, badge: label, reply: bubble, tab, side } = layout;
  Object.assign(hud.style, {
    left: box.x + 'px',
    top: box.y + 'px',
    width: box.width + 'px',
    height: box.height + 'px',
  });
  Object.assign(status.style, { left: label.x - box.x + 'px', top: label.y - box.y + 'px' });
  let tailAnchorX;
  if (bubble) {
    Object.assign(reply.style, {
      left: bubble.x - box.x + 'px',
      top: bubble.y - box.y + 'px',
      width: bubble.width + 'px',
    });
    if (side === 'above' || side === 'below') {
      // Reserve the status tab's gap. The tail still points to the actual face.
      const anchors = [tab.x - 26, tab.x + tab.width + 26].filter(
        (x) => x >= bubble.x + 18 && x <= bubble.x + bubble.width - 18,
      );
      tailAnchorX = anchors.sort((a, b) => Math.abs(a - faceX) - Math.abs(b - faceX))[0];
    }
    drawReplySurface(bubble, faceX, faceY, tailAnchorX);
    replyText.scrollTop = 0;
    replyEdge = { ...tab };
    Object.assign(replyToggle.style, {
      left: tab.x + 'px',
      top: tab.y + 'px',
      width: tab.width + 'px',
      height: tab.height + 'px',
    });
    replyToggle.dataset.side = side;
    replyToggle.toggleAttribute('data-expanded', !replyCollapsed);
  } else replyEdge = undefined;
  hudPlacement = {
    x: parkedPoint.x,
    y: parkedPoint.y,
    hud: box,
    current: box,
    edge: replyEdge && { ...replyEdge },
    collapsed: replyCollapsed,
    faceX,
    faceY,
    bubble: bubble && { ...bubble },
    tailAnchorX,
  };
}

function setReplyNear(value) {
  replyNear = value === true;
  replyToggle.hidden = !replyEdge || parked.hidden || (replyCollapsed && !replyNear);
}

function replyState() {
  const replyControls = [];
  if (!parked.hidden && !reply.hidden && !replyNavigation.hidden)
    for (const [action, button] of [
      ['previous', replyPrevious],
      ['next', replyNext],
    ]) {
      if (button.disabled) continue;
      const { x, y, width, height } = button.getBoundingClientRect();
      replyControls.push({ action, x, y, width, height });
    }
  if (!parked.hidden && !reply.hidden && !replyReplay.hidden) {
    const { x, y, width, height } = replyReplay.getBoundingClientRect();
    replyControls.push({ action: 'replay', replyId: replyReplay.dataset.replyId, x, y, width, height });
  }
  return {
    replyEdge,
    replyControls,
    replyCollapsed,
    ...(hudPlacement && {
      replyLayout: {
        x: parkedPoint.x,
        y: parkedPoint.y,
        hud: { ...hudPlacement.current },
        collapsed: replyCollapsed,
      },
    }),
  };
}

function replyFits(text) {
  const style = getComputedStyle(replyText);
  replyMeasure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const width = Math.max(
    1,
    replyText.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
  );
  const lines = Math.max(
    1,
    Math.floor((Math.min(150, innerHeight - 88) - 18) / parseFloat(style.lineHeight)),
  );
  let used = 0,
    count = 1;
  for (const word of text.split(' ')) {
    const segment = (used ? ' ' : '') + word;
    if (used + replyMeasure.measureText(segment).width <= width) {
      used += replyMeasure.measureText(segment).width;
      continue;
    }
    if (used) {
      count++;
      used = 0;
    }
    for (const character of Array.from(word)) {
      const advance = replyMeasure.measureText(character).width;
      if (used && used + advance > width) {
        count++;
        used = 0;
      }
      used += advance;
    }
    if (count > lines) return false;
  }
  return true;
}

function renderReply() {
  if (!replySnapshot) return;
  const width = replyText.clientWidth;
  if (width < 24) {
    replyText.textContent = replySnapshot.text.trim();
    replyNavigation.hidden = true;
    replyReplay.hidden = true;
    return;
  }
  if (replyDirty || width !== replyLayoutWidth) {
    replyPages.update(replySnapshot, replyFits, `${width}:${replyFontRevision}`);
    replyDirty = false;
    replyLayoutWidth = width;
  }
  const view = replyPages.view();
  replyText.textContent = view.text;
  replyReplay.hidden = !view.text || !replySnapshot.replayable.has(view.replyId);
  replyReplay.dataset.replyId = replyReplay.hidden ? '' : view.replyId;
  replyNavigation.hidden = view.total < 2 || !view.text;
  replyPrevious.disabled = !view.previous;
  replyNext.disabled = !view.next;
  replyPosition.textContent = `${view.index + 1} / ${view.total}`;
}

function showHud() {
  reply.hidden = parked.hidden || !replyText.textContent || replyCollapsed;
  status.hidden = parked.hidden || !status.textContent;
  if (parked.hidden || !replyText.textContent) replyEdge = undefined;
  positionHud();
  setReplyNear(replyNear);
}

function setReply({ text, turnId, collapsed, autoCollapsed, history, replayable } = {}) {
  if (typeof text !== 'string' || typeof turnId !== 'string') return false;
  if (turnId !== replyTurn) {
    replyTurn = turnId;
    replyCollapsed = collapsed === true;
  }
  if (typeof autoCollapsed === 'boolean') {
    replyCollapsed = autoCollapsed;
    replyNear = false;
  }
  replayable = new Set(Array.isArray(replayable) ? replayable.slice(-30) : []);
  reply.toggleAttribute('data-playable', replayable.size > 0);
  replySnapshot = { text, turnId, history, replayable };
  replyDirty = true;
  renderReply();
  replyToggle.setAttribute('aria-label', replyCollapsed ? replyLabels.show : replyLabels.hide);
  showHud();
  return replyState();
}

function toggleReply() {
  if (!replyEdge || !replyText.textContent || parked.hidden) return false;
  replyCollapsed = !replyCollapsed;
  replyNear = false;
  replyToggle.setAttribute('aria-label', replyCollapsed ? replyLabels.show : replyLabels.hide);
  showHud();
  return replyState();
}

function stepReply(direction) {
  if (![-1, 1].includes(direction) || parked.hidden || reply.hidden) return false;
  replyPages.step(direction);
  renderReply();
  showHud();
  return replyState();
}

function setStatus(value) {
  const { text = '', color, replyLabels: labels } = value ?? {};
  if (value !== null && (typeof text !== 'string' || !/^#[\da-f]{6}$/i.test(color))) return false;
  meshMode = ['listen','think','talk'].includes(value?.motion) ? value.motion : 'idle';
  meshSpeaking = value?.speaking === true;
  meshPoseEffects = value?.poseEffects ?? TELEPORT_LIGHTNING_DEFAULTS;
  const wasSleeping = sleeping;
  sleeping = value?.sleeping === true;
  billPowerAllowed = value?.billPowerAllowed === true;
  if (billArt(parkedImage.src)) {
    if (sleeping || meshSpeaking || meshMode !== 'idle') stopBillDance();
    if (sleeping) clearFracture();
    alignBill(parkedImage.src);
  }
  if (sleeping !== wasSleeping) {
    desktopBlink = null;
    redrawMouth();
    scheduleBlink();
  }
  document.body.dataset.sleeping = String(sleeping);
  if (sleeping) {
    surface.stop();
    wave.stop();
    pat.clear();
    document.getElementById('avatar-tap')?.remove();
  }
  if (typeof labels?.show === 'string' && typeof labels?.hide === 'string') {
    replyLabels = labels;
    replyToggle.setAttribute('aria-label', replyCollapsed ? labels.show : labels.hide);
  }
  if (typeof labels?.previous === 'string') {
    replyPrevious.setAttribute('aria-label', labels.previous);
    replyPrevious.title = labels.previous;
  }
  if (typeof labels?.next === 'string') {
    replyNext.setAttribute('aria-label', labels.next);
    replyNext.title = labels.next;
  }
  if (typeof labels?.navigation === 'string')
    replyNavigation.setAttribute('aria-label', labels.navigation);
  if (typeof labels?.replay === 'string') {
    replyReplay.setAttribute('aria-label', labels.replay);
    replyReplay.title = labels.replay;
  }
  const clean = text.trim();
  if (status.textContent !== clean) status.textContent = clean;
  if (color)
    status.style.setProperty(
      '--avatar-signal',
      color === SIGNAL_STATES.online.color ? 'var(--cyan, #8ef5ed)' : color,
    );
  replyToggle.style.setProperty(
    '--avatar-signal',
    status.style.getPropertyValue('--avatar-signal'),
  );
  showHud();
  ensureMusicAnimation();
  return replyState();
}

function resizeEffect() {
  const bounds = { width: innerWidth, height: innerHeight };
  let region;
  if (flight.johnny) {
    const incoming = flight.johnnyArrival;
    region = johnnyTeleportViewport(
      incoming ? flight.to : flight.from,
      incoming ? (flight.arrival?.anchor ?? flight.anchor) : flight.anchor,
      bounds,
    );
  } else if (flight.effects?.teleportStyle === 'sandevistan') {
    flight.sandevistan ??= prepareSandevistan({
      ...flight,
      arrivalAnchor: flight.arrival?.anchor,
    });
    flight.stamps ??= sandevistanStamps(flight.sprite.art, flight.sandevistan);
    region = sandevistanViewport(flight.sandevistan, bounds);
  } else {
    flight.motion = prepareTeleportMotion({
      ...flight,
      scale: Math.min(flight.from.scale, flight.to.scale),
      bounds: flight.crossing ? undefined : bounds,
    });
    region = teleportViewport(
      flight.motion,
      flight.from,
      flight.to,
      flight.anchor,
      bounds,
      flight.arrival?.anchor,
    );
  }
  flight.region = region;
  const size = teleportBackingSize(region, devicePixelRatio || 1);
  Object.assign(effect.style, {
    left: `${region.x}px`,
    top: `${region.y}px`,
    width: `${region.width}px`,
    height: `${region.height}px`,
  });
  effect.width = size.width;
  effect.height = size.height;
  const scaleX = effect.width / region.width;
  const scaleY = effect.height / region.height;
  context.setTransform(scaleX, 0, 0, scaleY, -region.x * scaleX, -region.y * scaleY);
}

function markArrivalReady(run) {
  if (flight !== run || run.arrivalReady) return;
  run.arrivalReady = true;
  if (run.interactiveArrival === true)
    run.resolvePlay(run.arrival && run.park !== false ? parkedState() : true);
}

function parkArrival(run) {
  const { to, sprite, anchor, arrival, arrivalSprite } = run;
  parkedPoint = to;
  placeParked(to, arrival?.anchor ?? anchor);
  run.parkedClip = parked.style.clipPath;
  parkedImage.src = (arrival ? arrivalSprite : sprite).image.src;
  showPose(parkedImage.src, arrival?.dock);
  parked.hidden = false;
  redrawMouth();
  animatePose();
  scheduleBlink();
  showHud();
}

function paint() {
  const run = flight;
  const { from, to, frame, sprite, anchor, arrival, arrivalSprite, motion, region } = run;
  context.clearRect(region.x, region.y, region.width, region.height);
  if (run.sandevistan) {
    drawSandevistan(context, run.sandevistan, (frame * 1000) / fps, run.stamps, sprite.art);
    return;
  }
  draw(context, {
    frame,
    from,
    to,
    anchor,
    arrivalAnchor: arrival?.anchor,
    motion,
    viewport: region,
    materialize: run.park !== false,
    quickArrival: run.interactiveArrival === true,
    drawCapri(point, tint = 0, plates) {
      const atDestination = point === to && frame > arrivalStart;
      const arriving = atDestination && arrival;
      const { left, top, scale } = position(point, arriving ? arrival.anchor : anchor);
      if (atDestination && run.interactiveArrival === true) {
        // Reveal the live pose through the same bands while the canvas draws the lightning.
        if (run.parkedClip === undefined) parkArrival(run);
        const reveal = plates?.map((plate) => {
          const vertices = plate.map(({ x, y }) => `${x - left} ${y - top}`);
          return `M${vertices.join('L')}Z`;
        });
        parked.style.clipPath = reveal ? `path("${reveal.join(' ')}")` : run.parkedClip;
        markArrivalReady(run);
        return;
      }
      const image = arriving ? arrivalSprite : sprite;
      context.save();
      if (point.clip) {
        const { x, y, width, height } = point.clip;
        context.beginPath();
        context.rect(x, y, width, height);
        context.clip();
      }
      context.drawImage(image.art, left, top, scale, scale);
      if (tint > 0) {
        context.globalAlpha *= tint;
        context.drawImage(image.tint, left, top, scale, scale);
      }
      context.restore();
      if (atDestination) markArrivalReady(run);
    },
  });
  // These layers draw only the bolt. The other overlay or the home window draws Capri.
  if (run.park === false && frame >= arrivalStart) markArrivalReady(run);
}

function paintJohnny(run, elapsed) {
  const stage = johnnyTeleportStage(run.johnny, elapsed);
  if (!stage) {
    effect.hidden = true;
    return;
  }
  if (run.johnnyArrival !== stage.arrival || !run.region) {
    run.johnnyArrival = stage.arrival;
    resizeEffect();
  }
  const { x, y, width, height } = run.region;
  context.clearRect(x, y, width, height);
  effect.hidden = width === 1 && height === 1;
  if (!effect.hidden) {
    drawJohnnyTeleport(context, (stage.arrival && run.johnnyArrivalMotion) || run.johnny, stage.arrival ? run.to : run.from,
      stage.arrival ? (run.arrival?.anchor ?? run.anchor) : run.anchor, stage);
  }
  if (stage.arrival && stage.split < 0.14 && run.park !== false && run.parkedClip === undefined) {
    // Warm a live frame behind the last strips, so a destination doesn't flash a still portrait.
    parked.style.visibility = 'hidden';
    run.revealMesh = true;
    parkArrival(run);
    characterMesh?.drawNow();
  }
}

function playJohnny(run) {
  effect.dataset.style = 'johnny';
  let lastExposure = -1;
  const step = (now) => {
    if (flight !== run) return;
    if (motionPreference.matches) return complete(run);
    const elapsed = Math.max(0, now - run.started);
    const exposure = Math.floor((elapsed + 1) * 60 / 1000);
    if (exposure > lastExposure || elapsed >= run.johnny.travelMs) {
      paintJohnny(run, elapsed);
      lastExposure = exposure;
    }
    if (elapsed >= run.johnny.travelMs) {
      const waitingForMesh = run.revealMesh && characterMesh?.canvas.hidden &&
        !characterMesh.canvas.dataset.error && elapsed < run.johnny.travelMs + 160;
      if (!waitingForMesh) return complete(run);
    }
    run.raf = requestAnimationFrame(step);
  };
  step(performance.now());
  return run.played;
}

function complete(run = flight) {
  if (!run) return true;
  if (run.completed) return run.result;
  if (flight !== run) return false;
  run.completed = true;
  cancelAnimationFrame(run.raf);
  const { arrival, park } = run;
  flight = undefined;
  if (park !== false) {
    if (run.parkedClip === undefined) parkArrival(run);
    else parked.style.clipPath = run.parkedClip;
    if (artKeyFromUrl(parkedImage.src) !== artKey)
      void setFrame({ url: parkedImage.src, dock: parked.dataset.dock });
  }
  if (run.revealMesh) parked.style.visibility = '';
  effect.hidden = true;
  delete effect.dataset.style;
  // Parked animation uses the same sprite element without a full-screen canvas.
  effect.width = effect.height = 1;
  run.result = arrival && park !== false ? parkedState() : true;
  run.resolvePlay(run.result);
  run.resolveSettled(run.result);
  return run.result;
}

function finishArrival() {
  if (!flight?.arrivalReady) return false;
  return complete(flight);
}

function whenSettled() {
  if (flight) return flight.settled.then(whenSettled);
  if (teleportTrails.size) return Promise.all(teleportTrails).then(() => true);
  return true;
}

function lingerSandevistan(run, now) {
  const motion = run.sandevistan;
  if (!motion || now - run.started >= motion.endMs) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'teleport-trail';
  canvas.style.cssText = effect.style.cssText;
  canvas.width = effect.width;
  canvas.height = effect.height;
  const ink = canvas.getContext('2d');
  if (!ink) return;
  ink.setTransform(context.getTransform());
  const { x, y, width, height } = run.region;
  const { promise, resolve } = Promise.withResolvers();
  teleportTrails.add(promise);
  parked.before(canvas);
  let lastExposure = -1;
  function tick(time) {
    const elapsed = time - run.started;
    if (
      elapsed >= motion.endMs ||
      motionPreference.matches ||
      document.body.dataset.presentation === 'dialogue'
    ) {
      canvas.remove();
      teleportTrails.delete(promise);
      resolve();
      return;
    }
    const exposure = Math.floor((elapsed + 1) / trailInterval);
    if (exposure > lastExposure) {
      lastExposure = exposure;
      ink.clearRect(x, y, width, height);
      drawSandevistan(ink, motion, elapsed, run.stamps);
    }
    requestAnimationFrame(tick);
  }
  tick(now);
}

async function play(startAt) {
  if (!prepared?.sprite || flight) return false;
  pat.clear();
  frameRequest = undefined;
  parked.hidden = true;
  surface.stop();
  replyNear = false;
  animatePose();
  scheduleBlink();
  showHud();
  const run = (flight = { ...prepared, frame: 0, raf: 0, arrivalReady: false });
  run.played = new Promise((resolve) => {
    run.resolvePlay = resolve;
  });
  run.settled = new Promise((resolve) => {
    run.resolveSettled = resolve;
  });
  prepared = undefined;
  if (flight.reduceMotion || motionPreference.matches || !context) {
    return complete(run);
  }
  const delay = Number.isFinite(startAt) ? Math.min(100, startAt - Date.now()) : 0;
  const started = performance.now() + delay;
  run.started = started;
  if (run.johnny) return playJohnny(run);
  resizeEffect();
  const travelMs = teleportTravelTime(run.effects);
  const frameAt = run.sandevistan
    ? (elapsed) => (elapsed * fps) / 1000
    : (elapsed) => lightningFrameAt(elapsed, travelMs);
  const stopAt = run.sandevistan
    ? (run.sandevistan.travelMs * fps) / 1000
    : flight.park === false
      ? boltOnlyFrames
      : frames - 1;
  const settle = (now) => {
    if (!motionPreference.matches) lingerSandevistan(run, now);
    return complete(run);
  };
  const elapsed = Math.max(0, performance.now() - started);
  run.frame = frameAt(elapsed);
  let lastExposure = Math.floor((elapsed + 1) / effectInterval);
  if (flight.frame >= stopAt) return settle(performance.now());
  effect.hidden = false;
  paint();
  function step(now) {
    if (flight !== run || run.completed) return;
    const elapsed = now - started;
    const next = frameAt(elapsed);
    if (next >= stopAt || motionPreference.matches) {
      settle(now);
      return;
    }
    // Sample wall-clock motion at most once per exposure on high-refresh displays.
    const exposure = Math.floor((elapsed + 1) / effectInterval);
    if (exposure > lastExposure) {
      lastExposure = exposure;
      run.frame = next;
      paint();
    }
    if (flight === run && !run.completed) run.raf = requestAnimationFrame(step);
  }
  run.raf = requestAnimationFrame(step);
  return run.played;
}

function pulse({ x, y, count, tone }) {
  if (tapReaction.level === 3 || sleeping || parked.hidden || ![x, y, count].every(Number.isFinite)) return;
  surface.stop();
  if (characterMesh?.model && !characterMesh.canvas.hidden) {
    showAvatarTapEffect(document.body, { x, y, count, tone, id: 'avatar-tap' });
    return;
  }
  if (Object.hasOwn(MUSIC_POSES, frameIdFor(parkedImage.src))) {
    headpat({ x, y });
    return;
  }
  if (!pat.hearts && !tapReaction.active) pat.react(parkedImage, frameIdFor(parkedImage.src), tone);
  showAvatarTapEffect(document.body, { x, y, count, tone, id: 'avatar-tap' });
}

function headpat(point) {
  if (!tapReaction.active && !sleeping && !parked.hidden) {
    if (characterMesh?.model && !characterMesh.canvas.hidden) {
      pulse({ ...point, count: 1, tone: 'affectionate' });
      return;
    }
    surface.stop();
    pat.play(
      parkedImage,
      point,
      undefined,
      !perchSprite.test(parkedImage.src) &&
        !Object.hasOwn(MUSIC_POSES, frameIdFor(parkedImage.src)),
      frameIdFor(parkedImage.src),
    );
  }
}

addEventListener('resize', () => {
  if (flight && !effect.hidden) {
    resizeEffect();
    paint();
  }
  positionHud();
});
document.fonts.addEventListener('loadingdone', () => {
  replyFontRevision++;
  replyDirty = true;
  positionHud();
});
function setPresentation(value) {
  if (!['character', 'dialogue'].includes(value)) return false;
  const changed = document.body.dataset.presentation !== value;
  document.body.dataset.presentation = value;
  if (changed && value === 'dialogue') {
    cameraMusic = null;
    surface.stop();
    wave.stop();
    cancelAnimationFrame(musicFrame);
    musicFrame = 0;
    clearTimeout(motionFrame);
    clearTimeout(blinkTimer);
    cancelAnimationFrame(faceFrame);
    faceFrame = 0;
    musicNotes?.destroy();
    musicNotes = undefined;
    pat.clear();
    stage.removeAttribute('data-beat-body');
    stage.querySelector('.avatar-beat-body')?.remove();
    beatBody.clear();
  } else if (changed) {
    redrawMouth();
    animatePose();
    scheduleBlink();
  }
  showHud();
  return parkedState();
}
globalThis.capriAvatarDetach = Object.freeze({
  billGlitch,
  setBillCursor(point) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y) || !billArt(parkedImage.src)) return;
    billCursor = point;
    alignBill(parkedImage.src);
  },
  setSantaHat: configureSantaHat,
  setPresentation,
  setTheme: (theme) => applyInterfaceTheme(theme),
  setTether: (value) => {
    musicDragging = Boolean(value);
    if (musicDragging) surface.stop();
    tether.draw(value);
    ensureMusicAnimation();
  },
  setMusic,
  prepare,
  park,
  play,
  settleFlight(willPark) {
    if (flight) return complete(flight);
    if (prepared || parked.hidden === willPark) return false;
    return willPark ? parkedState() : true;
  },
  finishArrival,
  captureTeleportFrame() {
    return parked.hidden ? null : characterMesh?.captureTeleportFrame();
  },
  pickPart(point) {
    if (
      parked.hidden ||
      document.body.dataset.presentation === 'dialogue' ||
      !Number.isFinite(point?.x) ||
      !Number.isFinite(point?.y)
    )
      return null;
    const part = characterMesh?.pick(point);
    return part === undefined ? { fallback: true } : { part };
  },
  whenSettled,
  pulse,
  headpat,
  setTapReaction(level) {
    if (!tapReaction.set(level)) return false;
    surface.stop();
    pat.clear();
    if (level === 3) wave.stop();
    clearTimeout(tapReactionTimer);
    if (level !== 3 && tapReaction.duration)
      tapReactionTimer = setTimeout(redrawMouth, tapReaction.duration);
    redrawMouth();
    return true;
  },
  playWave() {
    surface.stop();
    if (wave.available()) pat.clear();
    void wave.play();
  },
  playJohnnyGesture(request) {
    return Date.now() <= request?.expires && characterMesh?.playGesture(request.name) === true;
  },
  async playSurface({ action, side } = {}) {
    const point = parkedPoint;
    const url = parkedImage.src;
    if (parked.hidden || !spriteAddress.test(url)) return false;
    const image = await loadFrame(url, artKeyFromUrl(url));
    if (parked.hidden || parkedPoint !== point || parkedImage.src !== url) return false;
    pat.clear();
    return surface.play(action, image, frameIdFor(url), side);
  },
  stopSurface: () => surface.stop(),
  showObservation: (kind) => {
    if (!sleeping && !parked.hidden && document.body.dataset.presentation !== 'dialogue')
      playAvatarObservation(stage, kind, frameIdFor(parkedImage.src));
  },
  setFrame,
  setArtKey,
  setPlacement,
  cancelPlacement,
  settlePlacement,
  setMouth,
  setFace,
  setReply,
  stepReply,
  setReplyNear,
  toggleReply,
  setStatus,
  waitForMotionChange(previous) {
    if (motionPreference.matches !== previous) return motionPreference.matches;
    return new Promise((resolve) => {
      motionPreference.addEventListener('change', (event) => resolve(event.matches), {
        once: true,
      });
    });
  },
});
