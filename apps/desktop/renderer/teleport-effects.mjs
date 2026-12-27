// SPDX-License-Identifier: GPL-3.0-only
export const DRAG_LIGHTNING_COLOR = '#f50019';

export const DRAG_LIGHTNING_RANGES = Object.freeze({
  avatarDragTetherThickness: { min: 10, max: 200, defaultValue: 100 },
  avatarDragTetherClassicGlow: { min: 0, max: 100, defaultValue: 0 },
  avatarDragTetherClassicSparkAmount: { min: 0, max: 100, defaultValue: 50 },
  avatarDragTetherClassicSparkTravel: { min: 0, max: 100, defaultValue: 50 },
  avatarDragTetherBranches: { min: 0, max: 200, defaultValue: 100 },
  avatarDragTetherBloom: { min: 0, max: 200, defaultValue: 100 },
  avatarDragTetherBloomWidth: { min: 25, max: 200, defaultValue: 100 },
  avatarDragTetherGlints: { min: 0, max: 200, defaultValue: 100 },
  avatarDragTetherDischargeRate: { min: 50, max: 200, defaultValue: 100 },
  avatarDragTetherLifetime: { min: 50, max: 200, defaultValue: 100 },
  avatarDragTetherSparkAmount: { min: 0, max: 200, defaultValue: 100 },
  avatarDragTetherSparkTravel: { min: 0, max: 200, defaultValue: 100 },
  avatarDragTetherFlyingAmount: { min: 0, max: 200, defaultValue: 100 },
  avatarDragTetherFlyingSpeed: { min: 50, max: 200, defaultValue: 100 },
  avatarDragTetherFlyingSize: { min: 50, max: 200, defaultValue: 100 },
});

export const DRAG_LIGHTNING_DEFAULTS = Object.freeze({
  ...Object.fromEntries(
    Object.entries(DRAG_LIGHTNING_RANGES).map(([key, { defaultValue }]) => [key, defaultValue]),
  ),
  avatarDragTetherGlowColor: '#61caff',
  avatarDragTetherReducedFlash: false,
});

export const DRAG_TETHER_DEFAULTS = Object.freeze({
  ...DRAG_LIGHTNING_DEFAULTS,
  avatarDragTether: true,
  avatarDragTetherStyle: 'auto',
  avatarDragTetherColor: DRAG_LIGHTNING_COLOR,
  avatarDragTetherIntensity: 45,
  avatarDragTetherChaos: 55,
  avatarDragTetherDeadZone: 30,
});

export function resolveDragTetherStyle(style, johnny = false) {
  return style && style !== 'auto' ? style : johnny ? 'realistic' : 'classic';
}

const legacyDragLightningKeys = {
  avatarDragTetherThickness: 'teleportThickness',
  avatarDragTetherClassicGlow: 'teleportGlow',
  avatarDragTetherClassicSparkAmount: 'teleportSparkAmount',
  avatarDragTetherClassicSparkTravel: 'teleportSparkTravel',
  avatarDragTetherReducedFlash: 'teleportReducedFlash',
};

function validDragLightningValue(key, value) {
  if (key === 'avatarDragTetherReducedFlash') return typeof value === 'boolean';
  if (key === 'avatarDragTetherGlowColor')
    return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
  const { min, max } = DRAG_LIGHTNING_RANGES[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

export function validDragLightning(settings) {
  return Object.keys(DRAG_LIGHTNING_DEFAULTS).every((key) =>
    validDragLightningValue(key, settings[key]),
  );
}

export function dragLightningSettings(settings) {
  const glow = settings?.teleportGlow;
  return Object.fromEntries(
    Object.entries(DRAG_LIGHTNING_DEFAULTS).map(([key, fallback]) => {
      const current = settings?.[key];
      if (validDragLightningValue(key, current)) return [key, current];
      if (
        key === 'avatarDragTetherBloomWidth' &&
        validDragLightningValue('avatarDragTetherClassicGlow', glow)
      ) {
        // The shared glow setting used to add width to the realistic halo.
        return [key, fallback + Math.round(glow / 7.5)];
      }
      const legacyKey = legacyDragLightningKeys[key];
      const previous = legacyKey && settings?.[legacyKey];
      return [key, validDragLightningValue(key, previous) ? previous : fallback];
    }),
  );
}

export const TELEPORT_TRAVEL_RANGE = Object.freeze({
  min: 250,
  max: 1500,
  defaultValue: 650,
  step: 50,
  unit: ' ms',
});

function validTravelTime(value) {
  const { min, max, step } = TELEPORT_TRAVEL_RANGE;
  return Number.isInteger(value) && value >= min && value <= max && (value - min) % step === 0;
}

export function teleportTravelTime(settings) {
  const value = settings?.teleportTravelMs;
  return validTravelTime(value) ? value : TELEPORT_TRAVEL_RANGE.defaultValue;
}

export const TELEPORT_LIGHTNING_RANGES = Object.freeze({
  teleportIntensity: { min: 0, max: 100, defaultValue: 30 },
  teleportJaggedness: { min: 0, max: 100, defaultValue: 70 },
  teleportBranches: { min: 0, max: 100, defaultValue: 88 },
  teleportThickness: { min: 10, max: 200, defaultValue: 100 },
  teleportGlow: { min: 0, max: 100, defaultValue: 0 },
  teleportSparkAmount: { min: 0, max: 100, defaultValue: 50 },
  teleportSparkTravel: { min: 0, max: 100, defaultValue: 50 },
});

export const TELEPORT_LIGHTNING_DEFAULTS = Object.freeze({
  ...Object.fromEntries(
    Object.entries(TELEPORT_LIGHTNING_RANGES).map(([key, { defaultValue }]) => [key, defaultValue]),
  ),
  teleportColor: '#ff0033',
  teleportReducedFlash: false,
});

export const SANDEVISTAN_RANGES = Object.freeze({
  sandevistanHoldMs: { min: 100, max: 2000, defaultValue: 500, step: 25, unit: ' ms' },
  sandevistanCopies: { min: 1, max: 24, defaultValue: 12, step: 1, unit: '' },
  sandevistanHue: { min: 0, max: 359, defaultValue: 155, step: 1, unit: '°' },
  sandevistanHueStep: { min: -180, max: 180, defaultValue: 6, step: 1, unit: '°' },
  sandevistanTint: { min: 0, max: 100, defaultValue: 50, step: 1, unit: '%' },
});

export const TELEPORT_EFFECT_DEFAULTS = Object.freeze({
  ...TELEPORT_LIGHTNING_DEFAULTS,
  teleportTravelMs: TELEPORT_TRAVEL_RANGE.defaultValue,
  teleportStyle: 'auto',
  ...Object.fromEntries(
    Object.entries(SANDEVISTAN_RANGES).map(([key, { defaultValue }]) => [key, defaultValue]),
  ),
});

// Resolve only for rendering. The settings editor keeps the user's original values.
const billGold = '#ffda36';
export function characterTeleportEffects(settings, characterId) {
  if (characterId !== 'bill-cipher' || (settings.teleportStyle ?? 'auto') !== 'auto') return settings;
  const color = settings.teleportColor ?? TELEPORT_EFFECT_DEFAULTS.teleportColor;
  return { ...settings, billBolt: true,
    teleportColor: color.toLowerCase() === TELEPORT_EFFECT_DEFAULTS.teleportColor ? billGold : color };
}

export function characterTetherColor(settings, characterId) {
  const color = settings.avatarDragTetherColor ?? DRAG_LIGHTNING_COLOR;
  return characterId === 'bill-cipher' && (settings.avatarDragTetherStyle ?? 'auto') === 'auto' &&
    color.toLowerCase() === DRAG_LIGHTNING_COLOR ? billGold : color;
}

export function resolveTeleportStyle(style, johnny = false) {
  return style && style !== 'auto' ? style : johnny ? 'digital' : 'lightning';
}

export function defaultTeleportSound(characterId) {
  return characterId === 'johnny' ? 'johnny' : 'spark';
}

export function teleportLightningSettings(settings) {
  return Object.fromEntries(
    Object.entries(TELEPORT_LIGHTNING_DEFAULTS).map(([key, fallback]) => [
      key,
      settings?.[key] ?? fallback,
    ]),
  );
}

export function validTeleportLightning(settings) {
  return (
    typeof settings.teleportColor === 'string' &&
    /^#[\da-f]{6}$/i.test(settings.teleportColor) &&
    typeof settings.teleportReducedFlash === 'boolean' &&
    Object.entries(TELEPORT_LIGHTNING_RANGES).every(([key, { min, max }]) => {
      const value = settings[key];
      return Number.isInteger(value) && value >= min && value <= max;
    })
  );
}

export function teleportEffectSettings(settings) {
  return Object.fromEntries(
    Object.entries(TELEPORT_EFFECT_DEFAULTS).map(([key, fallback]) => [
      key,
      settings?.[key] ?? fallback,
    ]),
  );
}

export function validTeleportEffect(settings) {
  return (
    ['auto', 'lightning', 'sandevistan', 'digital'].includes(settings.teleportStyle) &&
    validTravelTime(settings.teleportTravelMs) &&
    validTeleportLightning(settings) &&
    Object.entries(SANDEVISTAN_RANGES).every(
      ([key, { min, max }]) =>
        Number.isInteger(settings[key]) && settings[key] >= min && settings[key] <= max,
    )
  );
}
