import { configureSantaHat, santaHat, santaPoster, SantaTexture, watchSantaHat } from './new-year/santa.mjs';
import { SubtitleController } from './subtitle-controller.mjs';
import { AttachmentComposer } from './attachment-composer.mjs';
import { HistoryAttachments } from './history-attachments.mjs';
import { VoicePlayer } from './voice-player.mjs';
import { bindAudioOutput, createAudioOutputContext } from './local-audio-output.mjs';
import { ReplyVisibility } from './reply-visibility.mjs';
import {
  REPLY_SPACE,
  REPLY_SPACE_MIN,
  REPLY_SPACE_MAX,
  MIN_COMPACT_HEIGHT,
  clampReplySpace,
  compactReplyHeight,
} from './reply-geometry.mjs';
import { VoiceEffectsPanel } from './voice-effects-panel.mjs';
import { InterfaceLanguage, NATIVE_RECOGNITION_SETUP, languageName } from './language-settings.mjs';
import { activeCharacterCopy } from './settings-copy.mjs';
import { prepareInterfaceLocale } from './interface-translations.mjs';
import { LanguagePanel } from './language-panel.mjs';
import { CompanionPanel } from './companion-panel.mjs';
import { UpdatesPanel } from './updates-panel.mjs';
import { UpdateNotification } from './update-notification.mjs';
import { ThinkingMode } from './thinking-mode.mjs';
import { showComposerSkill, skillToolbar } from './skill-toolbar.mjs';
import { InternetMode } from './internet-mode.mjs';
import { ModelsPanel } from './models-panel.mjs';
import { ConfirmationDialog } from './confirmation-dialog.mjs';
import { ConfirmationRequests } from './confirmation-requests.mjs';
import { ButtonFeedback } from './button-feedback.mjs';
import { InterfaceSounds, readInterfaceSoundVolume } from './interface-sounds.mjs';
import { revealPanel } from './panel-reveal.mjs';
import { inferencePrivacy } from './inference-privacy.mjs';
import { renderInferenceLabel } from './inference-panel.mjs';
import { InferencePicker } from './inference-picker.mjs';
import { GuideOverlay } from './guide-overlay.mjs';
import { faqContent } from './faq-content.mjs';
import { VoiceVolumeMenu } from './voice-volume-menu.mjs';
import { ClippingMenu } from './clipping-menu.mjs';
import { StartupPanel } from './startup-panel.mjs';
import { StartupIntro } from './startup-intro.mjs';
import { interfaceThemeColors } from './interface-theme.mjs';
import { FileAccessPanel } from './file-access-panel.mjs';
import { ApplicationsPanel } from './applications-panel.mjs';
import { InitiativePanel } from './initiative-panel.mjs';
import { ScreenPanel, screenImageWarning } from './screen-panel.mjs';
import { TimePanel } from './time-panel.mjs';
import { MicrophoneClient } from './microphone.mjs';
import { microphoneButtonState, setMicrophoneButtonBusy } from './microphone-button.mjs';
import { CallMicrophone } from './call-microphone.mjs';
import { SystemMusicClient } from './system-music-capture.mjs';
import { MusicAnimation, MusicPoseLayer, MusicNotesLayer } from './music-animation.mjs';
import { syncSleepBreathing } from './music-beat-motion.mjs';
import { guitarMusicActive, musicAnimationReady, musicBreathingTempo, musicTempoReady } from './music-listening-settings.mjs';
import { HolidayDecor, HOLIDAY_MODE_LABELS, nextHolidayLightMode } from './holiday-decor.mjs';
import { scheduleLetter } from './new-year/season.mjs';
import { SpeechPanel } from './speech-panel.mjs';
import { dimmingFeatherRatio, validateDimming, shadeBounds } from './dimming-settings.mjs';
import { DimmingMask } from './dimming-mask.mjs';
import { dockScrollViewports } from './panel-frames.mjs';
import { OverflowTicker } from './overflow-ticker.mjs';
import { clipIntent, isClipCommand } from './clip-command.mjs';
import { characterWakeAddress } from './wake-phrase.mjs';
import { clippingMessage } from './clipping-copy.mjs';
import { executableDraftIsLocal } from './computer-command.mjs';
import { explicitOwnerMemory } from './owner-memory-request.mjs';
import { standaloneTimeRequest } from '../../../packages/skills/src/timers/requests.mjs';
import { avatarTapsSleeping, isSleepCommand, visuallySleeping } from './sleep-service.mjs';
import { WakeFeedback, playScreenshotShutter } from './wake-feedback.mjs';
import { PresenceModel, SIGNAL_STATES } from './presence-model.mjs';
import { SignalFX } from './signal-fx.mjs';
import {
  animateInterface,
  cancelInterfaceFrame,
  configureInterfaceAnimation,
  requestInterfaceFrame,
} from './interface-animation.mjs';
import { PANEL_SECTIONS } from './settings-registry.mjs';
import { TimeHUD } from './stopwatch-hud.mjs';
import { MemoryHUD } from './memory-hud.mjs';
import { AnimationDirector, SpriteImages } from './animation-director.mjs';
import { AvatarWave } from './avatar-wave.mjs';
import { artKeyFromUrl, avatarArtKey, withArtKey } from './avatar-colors.mjs';
import { AvatarHeadpat } from './avatar-headpat.mjs';
import { AvatarTapReaction } from './avatar-tap-reaction.mjs';
import { playAvatarObservation } from './avatar-observation.mjs';
import { showAvatarTapEffect } from './avatar-tap-effect.mjs';
import { AvatarMouthLayer, AvatarVisemes, avatarPoseLandmarks, meshMouthAperture } from './avatar-mouth.mjs';
import { CharacterMesh } from './character-mesh.mjs';
import { clearAvatarFaceRigs } from './avatar-face-rig.mjs';
import { billArt, billIdleAllowed, billIdleKey, billSoundsEnabled, billName, billLabel } from '../bill-layout.mjs';
import { useMannequinGeometry } from '../avatar-mannequin-geometry.mjs';
import { cameraBreathScale, CameraFramePublisher } from './call-camera-frame.mjs';
import { playCharacterTeleport, playBillCue } from './avatar-teleport-sound.mjs';
import { johnnyAssemblyStart } from './johnny-teleport-motion.mjs';
import { teleportTravelTime } from './teleport-effects.mjs';
import { CRT_CURVATURE, screenSample } from './screen-geometry.mjs';
import {
  DEFAULT_AVATAR_LAYOUT,
  avatarRect,
  registeredAvatarRect,
  sleepingAvatarRect,
  fitAvatarLayout,
  avatarFacePoint,
  centerAvatarFace,
  clippedAvatarRect,
  moveAvatar,
  zoomAvatar,
  validateAvatarLayout,
} from './avatar-layout.mjs';
import { AVATAR_SIZE_PERCENT } from './avatar-size.mjs';

const api = window.capri;
const headpat = new AvatarHeadpat(document.getElementById('avatar-viewport'), () =>
  signalFx?.invalidate(),
);
const dimmingMask = new DimmingMask(document.getElementById('window-shade'));
const microphoneLabelTicker = new OverflowTicker(document.getElementById('microphone-label'));
const microphoneTextTicker = new OverflowTicker(document.getElementById('microphone-text'));
let characterName = 'Capri';
const ui = new InterfaceLanguage({ copy: (...args) => activeCharacterCopy(...args, characterName) });
const historyAttachments = new HistoryAttachments({
  openImage: (id) => api.openAttachmentImage(id),
  text: (value) => ui.text(value),
});
const thinkingMode = new ThinkingMode({
  button: document.getElementById('thinking-toggle'),
  preface: document.getElementById('thinking-preface'),
  progress: document.getElementById('thinking-progress'),
  approachButton: document.getElementById('thinking-approach-toggle'),
  approach: document.getElementById('thinking-approach'),
  api,
  ui,
  onError: (message) => notice(message),
  onChange: () => {
    if (document.body.dataset.initialized === 'true') {
      publishAvatarComposer();
      scheduleRegions();
    }
  },
});
const internetMode = new InternetMode({
  button: document.getElementById('internet-toggle'),
  status: document.getElementById('internet-status'),
  api,
  ui,
  onError: (message) => notice(message),
  onChange: () => {
    if (document.body.dataset.initialized === 'true') {
      publishAvatarComposer();
      scheduleRegions();
    }
  },
});
let codingEnabled = false;
const codingProjectHint = 'Choose and save a project folder to enable coding mode.';
const codingButton = document.getElementById('coding-toggle');
function showCodingMode(value) {
  codingEnabled = value?.enabled === true;
  codingButton.setAttribute('aria-pressed', String(codingEnabled));
  codingButton.title = ui.text(codingEnabled ? 'Coding mode: On' : 'Coding mode: Off');
  if (value?.projectRequired) notice(codingProjectHint, 'warning');
  else if (codingEnabled && noticeSource === codingProjectHint) notice();
}
codingButton.onclick = async () => {
  try {
    showCodingMode(await api.coding({ op: 'mode', enabled: !codingEnabled }));
  } catch (error) {
    notice(error.message);
  }
};
let musicState = {
  enabled: false,
  hearingMusic: false,
  settings: { enabled: false, notes: true, motion: true },
};
let musicNotes, currentMusicMotion;
let portraitBeatBody;
const musicAnimation = new MusicAnimation(),
  musicPose = new MusicPoseLayer();
const musicButton = document.getElementById('music-toggle');
const newYearLetter = scheduleLetter({
  onLayout: scheduleRegions,
  portrait: document.getElementById('portrait-panel'),
  language: () => ui.language,
  recipient: () => api.letterRecipient(),
  onActive: (open) => {
    holdPortraitForReading(open || guide.active);
    const busy = open || confirmDialog.dialog.open || !elements['history-panel'].hidden ||
      !document.getElementById('dimming-panel').hidden ||
      Boolean(document.querySelector('.preferences-panel:not([hidden])'));
    api.interfaceBusy(busy).catch(() => {});
  },
});
const holidayModeButton = document.getElementById('holiday-light-cycle');
const holidayDecor = new HolidayDecor({
  canvas: document.getElementById('holiday-decor'),
  button: holidayModeButton,
  portrait: document.getElementById('portrait-panel'),
  reply: document.getElementById('subtitle-frame'),
  composer: document.querySelector('#input-dock .composer'),
  music: () => musicState,
  hasTempo: musicTempoReady,
});

function renderHolidayMode() {
  const mode = companionSettings?.holidayLightMode ?? 'twinkle';
  holidayModeButton.dataset.mode = mode;
  const label = ui.text('Change holiday light mode') + ' · ' + ui.text(HOLIDAY_MODE_LABELS[mode]);
  holidayModeButton.title = holidayModeButton.ariaLabel = label;
}

let changingHolidayMode = false;
holidayModeButton.addEventListener('click', async () => {
  if (changingHolidayMode || !companionSettings?.holidayLights) return;
  changingHolidayMode = true;
  try {
    await api.setHolidayLightMode(nextHolidayLightMode(companionSettings.holidayLightMode));
  } catch (error) {
    notice(error.message);
  } finally {
    changingHolidayMode = false;
  }
});

function updateSleepBreathing() {
  if (elements.sprite.dataset.frame !== 'pose-sleep') return;
  syncSleepBreathing(elements.sprite, musicBreathingTempo(musicState));
}
function renderMusicState() {
  const busy = ['starting', 'preparing'].includes(musicState.phase);
  musicButton.setAttribute('aria-pressed', String(musicState.enabled));
  musicButton.setAttribute('aria-busy', String(busy));
  musicButton.dataset.loading = String(busy);
  musicButton.disabled = musicState.supported === false;
  document.body.dataset.musicListening = String(musicAnimationReady(musicState));
  updateSleepBreathing();
  signalFx?.invalidate();
}
const musicClient = new SystemMusicClient({
  api,
  onState: () => renderMusicState(),
  onError: () => notice('Music listening could not start. Try again from Settings.', 'warning'),
});
window.capriStartMusicListening = async () => {
  if (!(await musicClient.start()))
    throw Error('Music listening could not start. Try again from Settings.');
};
musicButton.onclick = () =>
  api
    .setSkill({ id: 'capri.music', enabled: !skillState['capri.music']?.enabled })
    .catch((error) => notice(error.message, 'warning'));
const interfaceSounds = new InterfaceSounds();
const memoryHUD = new MemoryHUD({
  element: document.getElementById('memory-hud'),
  contextButton: document.getElementById('context-hud'),
  graphs: document.getElementById('process-graphs-hud'),
  warnings: document.getElementById('resource-warnings'),
  toggle: document.getElementById('monitor-display'),
  api,
  ui,
  onLayout: () => scheduleRegions(),
  onError: notice,
});
const timeHUD = new TimeHUD({
  element: document.getElementById('stopwatch-hud'),
  countdown: document.getElementById('timer-hud'),
  api,
  ui,
  onChange: () => scheduleRegions(),
  onError: notice,
  confirm: (options) => confirmDialog.ask(options),
});
let pendingAction = null;
let pendingActionTimer;
let dueReminder;
let computerTaskLabel;
let billPowerAllowed = false;
new ButtonFeedback((button, sound) => {
  if (
    !button.matches(
      '#settings-open, #support-author, #report-bug, #notice-report, #notice-repair-character, [data-monitor-menu], [data-monitor-open]',
    ) &&
    !(button.id === 'inference-label' && button.getAttribute('aria-expanded') === 'false')
  )
    void interfaceSounds.play(sound);
});
const confirmDialog = new ConfirmationDialog({
  ui,
  onChange: (open) => {
    if (open) presence.reveal();
    api
      .interfaceBusy(open || Boolean(document.querySelector('.preferences-panel:not([hidden])')))
      .catch(() => {});
    scheduleRegions();
  },
});
const startupPanel = new StartupPanel(ui);
const warmModelsButton = document.getElementById('models-warm');
let warmingModels = false;
let modelMemory = 'ready';
warmModelsButton.onclick = async () => {
  if (warmingModels || warmModelsButton.disabled) return;
  warmingModels = true;
  controls();
  try {
    await api.warmModels();
  } catch (error) {
    notice(
      String(error.message).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''),
    );
  } finally {
    warmingModels = false;
    controls();
  }
};
const confirmationRequests = new ConfirmationRequests({
  dialog: confirmDialog,
  prepare: () => mayLeaveSettings(null),
  respond: (value) => api.confirmAction(value),
});
let companionSettings;
let displayFrequency = null;
let avatarDisplayScale = 1;
let avatarScale = 1;
let replyVisibility, subtitleController;
let startupIntro;
let inference;
let noticeSource = '';
let noticeCharacterRepair = false;
let attachmentComposer,
  attachmentVision = false;
const wakeFeedback = new WakeFeedback({
  element: document.getElementById('wake-feedback'),
  root: document.body,
  text: (value) => ui.text(value),
  onSound: (value) => {
    if (!value.speaking && voicePlayer.source) return;
    microphoneClient?.playback(value);
  },
});
const elements = Object.fromEntries(
  [
    'messages',
    'welcome',
    'message',
    'send',
    'stop',
    'status',
    'notice',
    'reconnect',
    'sprite-region',
    'sprite',
    'avatar-expression',
    'handle',
    'announcement',
    'subtitle-stage',
    'last-input',
    'subtitle-text',
    'subtitle-state',
    'subtitle-controls',
    'subtitle-previous',
    'subtitle-next',
    'subtitle-position',
    'history-panel',
    'history-toggle',
    'history-close',
    'history-clear',
    'history-empty',
  ].map((id) => [id, document.getElementById(id)]),
);
const companionToolbar = document.createElement('div');
companionToolbar.className = 'companion-toolbar';
elements.handle.before(companionToolbar);
companionToolbar.append(elements.handle, document.getElementById('quick-actions'));
const dockTelemetry = document.querySelector('.dock-telemetry');
const callAudioDock = document.getElementById('call-audio-dock');
const inputDock = document.getElementById('input-dock');
const messages = new Map();
const messageViews = new Map();
let latestMessageId = null;
let activeAssistantId = null;
const modelsPanel = new ModelsPanel({
  api,
  ui,
  onError: notice,
  onOpen: (open) => preferencesOpened('models-panel', open),
});
window.addEventListener('capri-open-models', () =>
  modelsPanel.open(true).catch((error) => notice(error.message)),
);
const updatesPanel = new UpdatesPanel({
  api,
  ui,
  onError: notice,
  onOpen: (open) => preferencesOpened('updates-panel', open),
});
const updateNotification = new UpdateNotification({
  element: document.getElementById('update-notification'),
  ui,
  onLayout: () => {
    if (document.body.dataset.initialized === 'true') scheduleRegions();
  },
  onError: notice,
  onLater: () => api.remindUpdateLater(),
  onUpdate: async () => {
    await api.openSettings('updates');
    await api.remindUpdateLater();
    return api.downloadUpdate();
  },
});
window.addEventListener('capri-open-updates', () =>
  updatesPanel.open(true).catch((error) => notice(error.message)),
);
const companionPanel = new CompanionPanel({
  confirm: confirmDialog,
  api,
  ui,
  wakeOutputDevice: () => audioPlaybackDevice,
  onError: notice,
  onOpen: (open) => preferencesOpened('companion-settings', open),
  onChange: (value) => {
    companionSettings = value;
    applyWindowPresentation(value);
    updateAvatarScale();
    applyAvatarPalette(value.avatarColors);
    replyVisibility?.configure(value);
    presence.expandOnReply = value.expandOnReply !== false;
    memoryHUD.configure(value);
    signalFx?.configure(value);
    wakeFeedback.configure(value, () => api.wakeAudio());
  },
});
document.getElementById('support-author').onclick = () => api.openSettings('support');
document.getElementById('report-bug').onclick = () => api.openSettings('bug');
const inferencePicker = new InferencePicker({
  button: document.getElementById('inference-label'),
  api,
  ui,
  onError: notice,
  onLayout: scheduleRegions,
  isBusy: () => Boolean(activeTurnId),
  onMenuOpen: () => void interfaceSounds.play('menu-open-radial'),
});
document.getElementById('notice-report').onclick = () => api.openSettings('bug');
document.getElementById('notice-repair-character').onclick = () => api.openSettings('characters');
document.getElementById('notice-dismiss').onclick = () => notice();
const characterGraphicsWarning = document.getElementById('character-graphics-warning');
const characterGraphicsRestart = document.getElementById('character-graphics-restart');
const characterGraphicsReport = document.getElementById('character-graphics-report');
let character3dEnabled = true;
let character3dFailed = false;
let character3dCompatibilityFailed = false;
let characterGraphicsDismissed = false;
characterGraphicsRestart.onclick = async () => {
  characterGraphicsRestart.disabled = true;
  try {
    await api.restartWithCompatibleGraphics();
  } catch (error) {
    notice(error.message);
  } finally {
    characterGraphicsRestart.disabled = false;
  }
};
characterGraphicsReport.onclick = () => api.openSettings('bug').catch((error) => notice(error.message));
document.getElementById('character-graphics-dismiss').onclick = () => {
  characterGraphicsDismissed = true;
  renderCharacterGraphicsWarning();
};
const voiceSetupWarning = document.getElementById('voice-setup-warning');
let voiceSetupDismissed = false;
document.getElementById('voice-setup-characters').onclick = () =>
  api.openSettings('characters').catch((error) => notice(error.message));
document.getElementById('voice-setup-speech').onclick = () =>
  api.openSettings('voice').catch((error) => notice(error.message));
document.getElementById('voice-setup-dismiss').onclick = () => {
  voiceSetupDismissed = true;
  renderVoiceSetupWarning();
};
let applicationAccessState = { enabled: true };
let skillState = {};
function showApplicationAccess(value) {
  applicationAccessState = value;
  const button = document.querySelector('[data-quick="applications"]');
  button.setAttribute('aria-pressed', String(value.enabled));
  button.title = ui.text(value.enabled ? 'Pause application access' : 'Enable application access');
  applicationsPanel.showAccess(value);
}
document.querySelectorAll('[data-quick]').forEach((button) => {
  button.onclick = async () => {
    const feature = button.dataset.quick;
    if (feature === 'applications') {
      button.disabled = true;
      try {
        showApplicationAccess(await api.applicationAccess(!applicationAccessState.enabled));
      } catch (error) {
        notice(error.message);
      } finally {
        button.disabled = false;
      }
      return;
    }
    if (feature === 'companion') api.openSettings();
    else onEvent({ type: 'open-' + feature });
  };
  if (button.dataset.quick === 'applications')
    button.oncontextmenu = (event) => {
      event.preventDefault();
      void api.openSettings('applications');
    };
});
const inputMic = document.getElementById('input-microphone'),
  headerMic = document.getElementById('microphone-toggle');
inputMic.onclick = async () => {
  if (inputMic.disabled || headerMic.getAttribute('aria-busy') === 'true') return;
  if (document.body.dataset.commandListening === 'true') {
    if (microphoneClient.state.wakeState === 'disabled')
      microphoneClient.stop(true, { keepModelWarm: true });
    else api.listenNow().catch(() => notice('The microphone could not start.'));
    return;
  }
  if (voiceSettings.enabled) voicePlayer.unlock().catch(() => {});
  notice();
  const wasRunning = Boolean(microphoneClient.run);
  if (!wasRunning) await microphoneClient.start();
  if (microphoneClient.state.wakeState === 'disabled') {
    if (wasRunning) microphoneClient.stop(true, { keepModelWarm: true });
    return;
  }
  if (microphoneClient.state.status === 'listening')
    api.listenNow().catch(() => notice('The microphone could not start.'));
};
const syncInputMic = () => {
  const loading = headerMic.getAttribute('aria-busy') === 'true';
  inputMic.disabled = headerMic.disabled || loading;
  setMicrophoneButtonBusy(inputMic, loading);
  const active = !loading && document.body.dataset.commandListening === 'true';
  inputMic.setAttribute('aria-pressed', String(active));
  const label = ui.text(
    loading ? 'Preparing speech recognition…' : active ? 'Stop voice input' : 'Speak now',
  );
  inputMic.setAttribute('aria-label', label);
  inputMic.title = label;
};
new MutationObserver(syncInputMic).observe(headerMic, { attributes: true });
new MutationObserver(syncInputMic).observe(document.body, {
  attributes: true,
  attributeFilter: ['data-command-listening'],
});
syncInputMic();
{
  const heading = document.querySelector('#language-panel h2');
  if (heading) {
    const badge = document.createElement('small');
    badge.className = 'beta-badge';
    badge.textContent = ' (BETA)';
    heading.append(badge);
  }
}
let backend = { phase: 'starting', message: 'Starting local core…' };
let power = { phase: 'awake' };
function showPower(value) {
  power = value ?? { phase: 'awake' };
  if (power.phase !== 'awake') resumeMicrophoneAfterRestart = false;
  controls();
}
function syncSleepingVisual() {
  const wasSleeping = presence.sleeping;
  presence.setSleeping(visuallySleeping(power.phase, backend.phase));
  document.body.dataset.sleeping = String(presence.sleeping);
  if (presence.sleeping) portraitWave.stop();
  if (avatarTapsSleeping(power.phase, backend.phase)) headpat.clear();
  document.getElementById('sleep-indicator').hidden = !presence.sleeping;
  if (wasSleeping && !presence.sleeping) {
    billSound({ variant: 'wake', strength: 1 });
    presence.wakeUp({ reveal: presence.expandOnReply });
    director?.attend(performance.now(), true);
  }
}
let activeTurnId = null;
const pendingMusicTools = new Map();
let submitting = false;
let characterSwitchLocked = false;
let clearingHistory = false;
const responsePaintStarts = new Map();
let ready = false;
let resumeMicrophoneAfterRestart = false;
function resumeRestartedMicrophone() {
  if (!ready || !resumeMicrophoneAfterRestart) return;
  if (backend.phase === 'offline' || power.phase !== 'awake') resumeMicrophoneAfterRestart = false;
  if (!resumeMicrophoneAfterRestart || backend.phase !== 'ready') return;
  resumeMicrophoneAfterRestart = false;
  void microphoneClient.start();
}
let miniDraftRevision = 0,
  lastMiniSnapshot;
let dragPointer = null;
let dragMotion;
let regionsFrame = null;
let followOutput = true;
let companionLocale = ui.language;
const packetOriginLabel = document.querySelector('#packet-context > span');
let packetOrigin = 'YOU';
let packetPrompt = 'Connection established.';
const avatars = new Map();
let decodedImages;
let avatarPalette = '';
let characterRig = 'capri';
let needsCharacter = false;
let characterMesh, meshReplyTimer, textMovingUntil = 0;
const tapReaction = new AvatarTapReaction();
globalThis.capriCaptureTeleportFrame = () => characterMesh?.captureTeleportFrame();
function meshDialogueMode() {
  if (presence.speaking || performance.now() < textMovingUntil || presence.hasText && activeTurnId) return 'talk';
  if (activeTurnId) return 'think';
  if (presence.microphone || presence.typing || elements.message.value.trim()) return 'listen';
  return 'idle';
}
globalThis.capriPlayJohnnyGesture = (request) => {
  if (changingCharacter || avatarDetachPhase !== 'attached' || !characterMesh ||
      !(Date.now() <= request?.expires) || !characterMesh.model?.clips[request.name]) return false;
  presence.reveal();
  return characterMesh.playGesture(request.name);
};
let characterEpoch, characterFrameAttempt;
let changingCharacter = false;
const poseLandmarks = (frameId) => avatarPoseLandmarks(frameId, characterRig);
function characterLabel(label) {
  return characterName === 'Capri'
    ? ui.text(label.replace('{character}', 'Capri'))
    : ui.text(label, { character: characterName });
}
function applyCharacterLabels() {
  if (languagePanel.characterId === 'bill-cipher') {
    characterName = billName(ui.language);
    guide.wakeIdentity = { ...guide.wakeIdentity, characterName };
    guide.refresh();
    for (const label of document.querySelectorAll('[data-character-name]'))
      label.textContent = characterName.toUpperCase();
    setAvatarExpression(avatarExpression);
  }
  const greeting = elements.welcome.querySelector('p');
  if (greeting) {
    greeting.textContent = languagePanel.characterId === 'bill-cipher'
      ? languagePanel.value.conversation === 'ru'
        ? 'Ага! Так вот кто двигает моё окно.'
        : 'Aha! So you’re the one moving my window.'
      : ui.text("Hey. I'm here.");
  }
  const label = characterLabel('Message {character}');
  document.querySelector('label[for="message"]').textContent = label;
  elements.message.placeholder = characterLabel('Talk to {character}…');
  document.getElementById('subtitle-replay').ariaLabel =
    document.getElementById('subtitle-replay').title = ui.text('Listen again');
  document.getElementById('subtitle-resize').ariaLabel = ui.text('Resize reply');
  const spriteRegion = elements['sprite-region'];
  if (characterRig === 'mesh3d') spriteRegion.removeAttribute('title');
  else spriteRegion.title = characterLabel('Drag {character} · Scroll to zoom');
}
let director = null,
  frameImages = null,
  renderedFrame = null,
  frameCatalog = new Map();
let frameTicket = 0,
  frameSequence = 0,
  wantedFrame = '',
  wantedRevision = -1;
const reportedImageFailures = new Set();
let avatarRevision = -1;
let avatarExpression = 'Neutral';
let catalogReady = false;
let queuedSelection = null;
let avatarPlacement = { ...DEFAULT_AVATAR_LAYOUT };
let placementReady = false;
let avatarCenterFrame = 0;
let avatarZoom = null;
let spriteDrag = null;
let lastSpriteTap = null;
const presence = new PresenceModel();
// Reading a letter or a guide must survive the portrait's idle timeout.
function holdPortraitForReading(active) {
  presence.guiding = active;
  if (active) {
    presence.reveal();
    startupIntro?.cancel();
  } else presence.touch();
  scheduleRegions();
}
const guide = new GuideOverlay({
  language: () => ui.language,
  faq: () => faqContent(ui),
  ui,
  patchNotes: (shown) => api.patchNotes(shown),
  blocked: () => confirmDialog.dialog.open || newYearLetter.expanded,
  onActive: (active) => holdPortraitForReading(active || newYearLetter.expanded),
  onPanel: (panel) => {
    if (panel === 'inference') void inferencePicker.open(false, { preview: true });
    else if (inferencePicker.previewing) inferencePicker.close(false);
  },
  openSettings: (section) => api.openSettings(section),
  openLink: (id) => api.communityLink(id),
});
confirmDialog.dialog.addEventListener('close', () => guide.maybeStart());
const avatarDetachButton = document.getElementById('avatar-detach');
let avatarDetachPhase = 'attached';
let avatarDetachPending = false;
let desktopCue;
let desktopStatus;
const replySlot = document.getElementById('reply-slot');
const replyStage = elements['subtitle-stage'];
const replyFrame = document.getElementById('subtitle-frame');
const replyScroll = document.getElementById('subtitle-scroll');
const replyGrip = document.getElementById('subtitle-resize');
const replyLayout = document.body;
replyLayout.style.setProperty('--reply-max-space', REPLY_SPACE + 'px');
replyLayout.style.setProperty('--reply-min-compact', MIN_COMPACT_HEIGHT + 'px');
replyLayout.style.setProperty('--reply-visible-space', REPLY_SPACE + 'px');
const replyMotionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let replySlide, replyFade, replySlidePending;
let visibleReplySpace = REPLY_SPACE;
let focusReplyAfterReveal = false;
let replyDrag, replyDragHeight;

const currentReplyHeight = () =>
  replyDragHeight ?? companionSettings?.replyBubbleHeight ?? REPLY_SPACE;

replyGrip.setAttribute('aria-valuemin', REPLY_SPACE_MIN);
replyGrip.setAttribute('aria-valuemax', REPLY_SPACE_MAX);

async function saveReplyHeight(height) {
  replyDragHeight = height;
  try {
    const saved = await api.setReplyBubbleHeight(height);
    if (companionSettings) companionSettings = { ...companionSettings, replyBubbleHeight: saved };
  } catch (error) {
    notice(error.message);
  } finally {
    if (replyDragHeight === height && !replyDrag) replyDragHeight = undefined;
    scheduleRegions();
  }
}

replyGrip.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || replyDrag) return;
  event.preventDefault();
  replyDrag = { id: event.pointerId, y: event.clientY, height: currentReplyHeight() };
  replyGrip.setPointerCapture(event.pointerId);
  replyVisibility.hold('resize', true);
});
replyGrip.addEventListener('pointermove', (event) => {
  if (replyDrag?.id !== event.pointerId) return;
  replyDragHeight = clampReplySpace(replyDrag.height + event.clientY - replyDrag.y);
  scheduleRegions();
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  replyGrip.addEventListener(type, (event) => {
    if (replyDrag?.id !== event.pointerId) return;
    replyDrag = undefined;
    replyVisibility.hold('resize', false);
    if (type === 'pointerup' && replyDragHeight !== undefined) void saveReplyHeight(replyDragHeight);
    else {
      replyDragHeight = undefined;
      scheduleRegions();
    }
  });
}
replyGrip.addEventListener('keydown', (event) => {
  if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  void saveReplyHeight(clampReplySpace(currentReplyHeight() + (event.key === 'ArrowUp' ? -8 : 8)));
  scheduleRegions();
});

function animateReplyBubble() {
  return companionSettings?.replyAnimation === true && !replyMotionPreference.matches;
}

function settleReplyPresentation(hidden) {
  replySlide?.cancel();
  replySlide = null;
  replySlidePending = false;
  replyFade?.cancel();
  replyFade = null;
  replySlot.hidden = hidden;
  delete replySlot.dataset.resizing;
  if (!hidden && focusReplyAfterReveal) {
    focusReplyAfterReveal = false;
    document.getElementById('subtitle-collapse').focus({ preventScroll: true });
  }
  scheduleRegions();
}

function fitVerticalReply(hidden, motionAllowed) {
  const space = hidden ? 0 : currentReplyHeight();
  const changed = space !== visibleReplySpace;
  const animate =
    changed && (replySlidePending || replySlide) && motionAllowed && animateReplyBubble();

  if (animate) {
    const style = getComputedStyle(replyLayout);
    const from = {
      '--reply-visible-space': style.getPropertyValue('--reply-visible-space'),
      '--reply-reveal': replySlide ? style.getPropertyValue('--reply-reveal') : hidden ? '1' : '0',
    };
    replySlide?.cancel();
    replySlot.dataset.resizing = '';
    const slide = animateInterface(
      replyLayout,
      [from, { '--reply-visible-space': space + 'px', '--reply-reveal': hidden ? '0' : '1' }],
      { duration: 240, easing: 'ease-in-out' },
    );
    replySlide = slide;
    slide.onfinish = () => {
      if (replySlide === slide) settleReplyPresentation(hidden);
    };
  } else if (replySlidePending || (replySlide && (!motionAllowed || !animateReplyBubble()))) {
    settleReplyPresentation(hidden);
  }
  if (changed) {
    visibleReplySpace = space;
    replyLayout.style.setProperty('--reply-visible-space', space + 'px');
  }
  replySlidePending = false;
  return changed;
}

function presentReply(hidden) {
  if (replyLayout.hasAttribute('data-vertical-portrait')) {
    replySlidePending = true;
    if (!hidden) replySlot.hidden = false;
    return;
  }
  if (!document.body.hasAttribute('data-horizontal-portrait') || !animateReplyBubble()) {
    settleReplyPresentation(hidden);
    return;
  }
  const opacity = replyFade ? getComputedStyle(replyStage).opacity : hidden ? 1 : 0;
  const translate = replyFade
    ? getComputedStyle(replyStage).translate
    : hidden
      ? '0 0px'
      : '0 12px';
  replyFade?.cancel();
  replySlot.hidden = false;
  const fade = animateInterface(
    replyStage,
    [
      { opacity, translate },
      { opacity: hidden ? 0 : 1, translate: hidden ? '0 10px' : '0 0px' },
    ],
    { duration: hidden ? 165 : 235, easing: 'cubic-bezier(.25,.75,.25,1)', fill: 'both' },
  );
  replyFade = fade;
  fade.onfinish = () => {
    if (replyFade === fade) settleReplyPresentation(hidden);
  };
}

replyVisibility = new ReplyVisibility({
  onChange: ({ hidden, turnId }) => {
    const changed = hidden !== (document.body.dataset.replyHidden === 'true');
    document.body.dataset.replyHidden = String(hidden);
    if (hidden) focusReplyAfterReveal = false;
    replyStage.inert = hidden;
    document.getElementById('subtitle-collapse').hidden = hidden;
    if (hidden) document.getElementById('subtitle-replay').hidden = true;
    document.getElementById('subtitle-reveal').hidden = !hidden;
    if (changed) presentReply(hidden);
    subtitleController?.setHidden(hidden);
    const subtitle = subtitleController?.state;
    if (
      subtitle &&
      desktopCue?.turnId === subtitle.id &&
      (subtitle.turnId ?? subtitle.id) === turnId &&
      avatarDetachPhase !== 'attached'
    )
      void api.avatarReply({ ...desktopCue, autoCollapsed: hidden }).catch(() => {});
    scheduleRegions();
  },
});
replyStage.addEventListener('pointerenter', () => replyVisibility.hold('hover', true));
replyStage.addEventListener('pointerleave', () => replyVisibility.hold('hover', false));
replyStage.addEventListener('focusin', () => replyVisibility.hold('focus', true));
replyStage.addEventListener('focusout', () => replyVisibility.hold('focus', false));
document.addEventListener('selectionchange', () => {
  const selection = document.getSelection();
  replyVisibility.hold(
    'selection',
    Boolean(selection?.toString() && replyStage.contains(selection.anchorNode)),
  );
});
let signalFx;
let voiceSettings = { enabled: false, ready: false };
const replayButton = document.getElementById('subtitle-replay');
let replayClick = 0;
function syncReplyReplay() {
  const { status, text } = subtitleController.state;
  replayButton.hidden =
    replyVisibility.hidden === true ||
    !voiceSettings.replayAvailable ||
    status !== 'complete' ||
    !text.trim();
}
subtitleController = new SubtitleController({
  elements,
  ui,
  presence,
  getVoice: () => voicePlayer,
  getVoiceSettings: () => voiceSettings,
  onLayout: () => {
    syncReplyReplay();
    scheduleRegions();
  },
  onCue: (text, turnId = '') => {
    turnId ??= '';
    const fullText = subtitleController.state.text.slice(0, 16000);
    const replyStatus = subtitleController.state.status;
    const replayAvailable = voiceSettings.replayAvailable === true;
    if (
      avatarDetachPhase === 'attached' ||
      (text === desktopCue?.text &&
        turnId === desktopCue.turnId &&
        fullText === desktopCue.fullText &&
        replyStatus === desktopCue.replyStatus &&
        replayAvailable === desktopCue.replayAvailable)
    )
      return;
    const newDesktopReply = desktopCue?.turnId !== turnId;
    desktopCue = { text, turnId, fullText, replyStatus, replayAvailable };
    void api
      .avatarReply({
        ...desktopCue,
        ...(newDesktopReply && replyVisibility.hidden && { autoCollapsed: true }),
      })
      .catch(() => {});
  },
});
let voiceBusy = false;
let microphoneClient, screenPanel;
let savedScreenshotId = null;
let screenshotAudioContext, screenshotSample;
let audioPlaybackDevice = '';
async function cueAudioContext() {
  const deviceId = audioPlaybackDevice;
  if (!screenshotAudioContext || screenshotAudioContext.state === 'closed')
    screenshotAudioContext = createAudioOutputContext(deviceId, { latencyHint: 'interactive' });
  const context = screenshotAudioContext;
  await bindAudioOutput(context, deviceId);
  return audioPlaybackDevice === deviceId && context.state !== 'closed' ? context : null;
}
let lastBillCue = -Infinity;
function billSound({ variant, strength } = {}) {
  const now = performance.now();
  if (!variant || !billSoundsEnabled() || !billArt(elements.sprite.src) ||
      presence.sleeping || now - lastBillCue < 140) return;
  lastBillCue = now;
  void cueAudioContext().then(context => {
    if (now === lastBillCue && billArt(elements.sprite.src) && !presence.sleeping)
      playBillCue(context, variant, strength * (presence.speaking ? .35 : 1));
  }).catch(() => {});
}
if (typeof BroadcastChannel !== 'undefined') {
  const cues = new BroadcastChannel('capri.bill.detachedCue.v1');
  cues.onmessage = ({ data }) => {
    if (avatarDetachPhase === 'detached' && data?.variant && Number.isFinite(data.strength))
      billSound(data);
  };
  window.addEventListener('pagehide', () => cues.close(), { once: true });
}
async function screenshotSound() {
  try {
    const context = await cueAudioContext();
    if (!context) return;
    if (context.state === 'suspended') await context.resume();
    screenshotSample ??= api
      .screenshotSound()
      .then((bytes) =>
        bytes?.length ? context.decodeAudioData(Uint8Array.from(bytes).buffer) : null,
      )
      .catch(() => null);
    const buffer = await screenshotSample;
    if (buffer) {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.onended = () => source.disconnect();
      source.start();
    } else playScreenshotShutter(context);
  } catch {
    /* Saving succeeds even if the system audio device is unavailable. */
  }
}
let microphoneText = '',
  publishedCallAudio = '',
  callAudioUpdate,
  callSpeechRequest = null,
  callSpeechPending = false,
  allowModelCallAudio = false;
function publishCallAudio() {
  const mic = microphoneClient?.state;
  const output = voicePlayer.callOutputState();
  const state = {
    micListening: mic?.enabled && mic.status === 'listening',
    systemAudioActive: mic?.systemAudioActive === true,
    systemAudioPending: mic?.systemAudioPending === true,
    systemAudioReview: mic?.systemAudioReview === true,
    systemAudioWake: mic?.systemAudioWake === true,
    callOutputReady: output.available,
    mixingMic: output.mixingMic,
    shareReplies: output.shareReplies,
    deviceId: output.available ? output.deviceId : '',
  };
  const serialized = JSON.stringify(state);
  if (serialized !== publishedCallAudio) {
    publishedCallAudio = serialized;
    callAudioUpdate = api.publishCallAudio(state).catch(() => {
      if (publishedCallAudio === serialized) publishedCallAudio = '';
    });
  }
  return callAudioUpdate;
}
function lastCallReply() {
  const last = messages.get(latestMessageId);
  return last?.role === 'assistant' && last.status === 'complete' ? last.text : '';
}
async function speakInCall(text, model = false) {
  if (callSpeechPending || !voicePlayer.callOutputState().available || !text?.trim()) return;
  if (
    model &&
    (!allowModelCallAudio || attachmentComposer?.items.length || attachmentComposer?.pending)
  )
    return;
  const id = crypto.randomUUID();
  callSpeechRequest = id;
  callSpeechPending = true;
  controls();
  try {
    if (!(await api.speakInCall({ id, text, ...(model && { model }) }))) callSpeechRequest = null;
  } catch (error) {
    callSpeechRequest = null;
    notice(error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''));
  } finally {
    callSpeechPending = false;
    controls();
  }
}
let callOutputGeneration = 0;
const callMicrophone = new CallMicrophone({ onLost: () => voicePlayer.disableCallOutput() });
const voicePlayer = new VoicePlayer({
  onPlayback: subtitlePlayback,
  enumerateCallOutputs: () => api.callAudioDevices(),
  onCallOutputState: () => {
    if (!voicePlayer.callOutputState().available) {
      callSpeechRequest = null;
      callMicrophone.stop();
    }
    void publishCallAudio();
    controls();
  },
  onState: (value) => {
    voiceBusy = value.busy;
    replyVisibility.playback(voicePlayer.turnId, value.busy);
    api
      .playbackState(
        value.completedTurnId ? { completedTurnId: value.completedTurnId } : value.busy,
      )
      .catch(() => {});
    presence.playback({ busy: value.busy, speaking: Boolean(value.text) });
    document.body.dataset.speaking = String(Boolean(value.text));
    microphoneClient?.playback({
      speaking: Boolean(value.text),
      text: value.text ?? '',
      outputBusy: value.busy && !value.waiting,
    });
    musicClient.playback({
      speaking: Boolean(value.text),
      outputBusy: value.busy && !value.waiting,
    });
    controls();
  },
  onError: (error) => {
    console.error('Voice playback failed:', error?.message ?? 'Unknown audio output error');
    api.stopVoice().catch(() => {});
    notice(
      error?.code === 'CAPRI_SPEAKER_OUTPUT'
        ? error.message
        : 'Audio playback failed. Try unmuting Capri again.',
    );
  },
});
function applyAudioRouting(value) {
  const id = value?.routes?.speaker ?? '';
  if (id !== audioPlaybackDevice) {
    companionPanel.stopWakePreview();
    audioPlaybackDevice = id;
    if (screenshotAudioContext?.state !== 'closed')
      void screenshotAudioContext?.close().catch(() => {});
    screenshotAudioContext = undefined;
  }
  interfaceSounds.setOutputDevice(id);
  modelsPanel.voices.setOutputDevice(id);
  timePanel.setOutputDevice(id);
  void voicePlayer.setSpeakerDevice(id).catch((error) => notice(error.message));
}
const voiceEffectsPanel = new VoiceEffectsPanel({
  api,
  ui,
  onSettings: (value) => voicePlayer.setEffects(value),
  onOpen: (open) => preferencesOpened('voice-effects-panel', open),
  onError: notice,
});
const languagePanel = new LanguagePanel({
  confirm: confirmDialog,
  api,
  ui,
  onChange: refreshInterface,
  onOpen: (open) => preferencesOpened('language-panel', open),
  onError: notice,
});
const fileAccessPanel = new FileAccessPanel({
  api,
  ui,
  onOpen: (open) => preferencesOpened('file-access-panel', open),
  onError: notice,
});
const applicationsPanel = new ApplicationsPanel({
  api,
  ui,
  onOpen: (open) => preferencesOpened('applications-panel', open),
  onError: notice,
});
const speechPanel = new SpeechPanel({
  api,
  ui,
  onOpen: (open) => preferencesOpened('speech-panel', open),
  onError: notice,
});
const initiativePanel = new InitiativePanel({
  api,
  ui,
  companion: companionPanel,
  saveRoaming: () => companionPanel.save(false),
  onOpen: (open) => preferencesOpened('initiative-panel', open),
  onError: notice,
});
let screenFormTimer;
screenPanel = new ScreenPanel({
  onFormChange: () => {
    if (screenFormTimer || !screenPanel) return;
    screenFormTimer = setTimeout(() => {
      screenFormTimer = null;
      api.screenFormState(screenPanel.formState()).catch(() => {});
    }, 100);
  },
  api,
  ui,
  onOpen: (open) => preferencesOpened('screen-panel', open),
  onError: notice,
  onSend: () => {
    voicePlayer.stop();
    if (voiceSettings.enabled) voicePlayer.unlock().catch(() => {});
  },
});
window.capriRunScreenCommand = (command) => screenPanel.formCommand(command);
window.capriStartScreenFromPicker = (selection) => screenPanel.startFromPicker(selection);
const timePanel = new TimePanel({
  api,
  ui,
  onOpen: (open) => preferencesOpened('time-panel', open),
  onError: notice,
});
document.getElementById('time-alert-open').onclick = () => {
  document.getElementById('time-alert').hidden = true;
  void timePanel.open(true);
  scheduleRegions();
};
document.getElementById('time-alert-dismiss').onclick = async () => {
  const id = dueReminder?.id;
  document.getElementById('time-alert').hidden = true;
  dueReminder = null;
  if (id) await api.timeAction({ action: 'cancel', id }).catch((error) => notice(error.message));
  scheduleRegions();
};
for (const [id, accepted] of [
  ['action-approve', true],
  ['action-reject', false],
])
  document.getElementById(id).onclick = async () => {
    if (!pendingAction) return;
    const request = pendingAction;
    document.getElementById('action-approve').disabled = true;
    document.getElementById('action-reject').disabled = true;
    try {
      const value = await api.actionRespond({ id: request.id, accepted });
      notice(ui.text(value.confirmation ?? (value.cancelled ? 'Cancelled.' : 'Done.')));
    } catch (error) {
      notice(error.message);
    } finally {
      document.getElementById('action-approve').disabled = false;
      document.getElementById('action-reject').disabled = false;
    }
  };
async function mayLeaveSettings(id) {
  for (const panel of [languagePanel, companionPanel]) {
    if (
      !panel.panel.hidden &&
      (panel.panel.id !== id || id === 'companion-settings') &&
      !(await panel.beforeClose())
    )
      return false;
  }
  return true;
}
let navigationBusy = false;
async function preferencesOpened(id, open) {
  if (open) {
    await api.openSettings(PANEL_SECTIONS[id] ?? 'general');
    return false;
  }
  if (navigationBusy) return false;
  navigationBusy = true;
  try {
    if (open ? !(await mayLeaveSettings(id)) : !(await mayLeaveSettings(null))) return false;
    if (open) {
      setHistory(false);
      for (const p of document.querySelectorAll('.preferences-panel')) p.hidden = p.id !== id;
      document.getElementById('dimming-panel').hidden = true;
      presence.reveal();
    }
    api.interfaceBusy(open).catch(() => {});
    scheduleRegions();
    return true;
  } finally {
    navigationBusy = false;
  }
}
microphoneClient = new MicrophoneClient({
  api,
  onState: (value) => {
    callMicrophone.sync(microphoneClient?.run?.stream);
    void publishCallAudio();
    wakeFeedback.settings(value);
    presence.microphone =
      value.enabled && value.status === 'listening' && value.wakeState !== 'waiting';
    presence.wake = value.enabled && value.status === 'listening' && value.wakeState === 'waiting';
    document.body.dataset.microphone = value.status;
    const code = (value.language ?? 'en').toUpperCase();
    renderMicrophoneLabel(value);
    if (!value.enabled && !microphoneText)
      document.getElementById('microphone-preview').hidden = true;
    else document.getElementById('microphone-preview').hidden = false;
    controls();
    redrawAvatar();
  },
  onText: (value) => {
    microphoneText = value.text;
    renderMicrophoneLabel(microphoneClient.state);
    document.getElementById('microphone-preview').hidden =
      !value.text && !microphoneClient.state.enabled;
    document.getElementById('microphone-preview').dataset.final = String(value.final);
    if (value.text) {
      director?.attend(performance.now(), true);
      presence.replyAttention();
    }
    if (value.final && value.autoSend === false && !elements.message.value.trim()) {
      elements.message.value = value.text;
      sizeInput();
    }
    redrawAvatar();
    controls();
  },
  onInterrupt: () => {
    voicePlayer.stop();
    director?.attend(performance.now(), true);
    presence.replyAttention();
  },
  onWake: (_event, context) => {
    if (audioPlaybackDevice)
      void cueAudioContext().then(
        (output) => wakeFeedback.activate(output),
        () => wakeFeedback.activate(null),
      );
    else wakeFeedback.activate(context);
    presence.wakeUp({ reveal: presence.expandOnReply });
    director?.attend(performance.now(), true);
    redrawAvatar();
    scheduleRegions();
  },
  onError: (message) => notice(message),
  onLevel: (value) => {
    document
      .getElementById('microphone-preview')
      .style.setProperty('--microphone-level', String(value));
    document.getElementById('wake-feedback').style.setProperty('--level', String(value));
  },
});
window.capriRunCallAudioCommand = async ({
  action,
  deviceId,
  micDeviceId,
  wakeFromSystem,
  systemToken,
  mixMic,
  enabled,
}) => {
  if (action === 'output-on') {
    const generation = ++callOutputGeneration;
    voicePlayer.disableCallOutput();
    callMicrophone.stop();
    try {
      const stream = mixMic
        ? await callMicrophone.start({
            deviceId: micDeviceId,
            shared: microphoneClient.run?.stream,
          })
        : null;
      if (generation !== callOutputGeneration) return;
      await voicePlayer.enableCallOutput(deviceId, stream);
    } catch (error) {
      if (generation === callOutputGeneration) {
        callMicrophone.stop();
        voicePlayer.disableCallOutput();
      }
      throw error;
    }
  }
  if (action === 'output-off') {
    callOutputGeneration++;
    callMicrophone.stop();
    voicePlayer.disableCallOutput();
  }
  if (action === 'share-replies') voicePlayer.setCallReplySharing(enabled);
  if (action === 'system-on') {
    if (microphoneClient.state.status !== 'listening')
      throw new Error('System audio requires an active microphone in Capri.');
    if (!(await microphoneClient.setSystemAudio(true, wakeFromSystem, systemToken)))
      throw new Error('System audio could not start. Microphone input is still active.');
  }
  if (action === 'system-off') await microphoneClient.setSystemAudio(false);
  // Flush the setting before returning to the Settings window.
  await publishCallAudio();
};
document.getElementById('call-speak').onclick = () => speakInCall(elements.message.value);
document.getElementById('call-speak-last').onclick = () => speakInCall(lastCallReply());
document.getElementById('call-ask').onclick = () => speakInCall(elements.message.value, true);
document.getElementById('call-output-stop').onclick = () => voicePlayer.disableCallOutput();
const voiceButton = document.getElementById('voice-toggle');
const voiceVolumeMenu = new VoiceVolumeMenu({
  button: voiceButton,
  api,
  ui,
  player: voicePlayer,
  onError: notice,
  onLayout: scheduleRegions,
});
function renderVoiceButton() {
  const active = skillState['capri.voice-output']?.enabled === true;
  const { enabled, language, error, ready, idle } = voiceSettings;
  voiceButton.setAttribute('aria-pressed', String(active && enabled));
  const label = ui.text(
    !active
      ? 'Spoken replies'
      : language === 'off'
        ? 'Text replies only'
        : error
          ? 'Retry voice'
          : enabled
            ? 'Mute Capri'
            : 'Unmute Capri',
  );
  // The inactive skill's button opens Settings even if no spoken language is selected.
  voiceButton.disabled = active && language === 'off';
  voiceButton.setAttribute('aria-label', label);
  voiceButton.title =
    active && !error && enabled && !ready && !idle && language !== 'off'
      ? ui.text('Capri’s voice is loading…')
      : label;
}
function renderVoiceSetupWarning() {
  const needed = voiceSettings.johnnySetupRequired && skillState['capri.voice-output']?.enabled;
  if (!needed) voiceSetupDismissed = false;
  const hidden = !needed || voiceSetupDismissed;
  if (voiceSetupWarning.hidden === hidden) return;
  voiceSetupWarning.hidden = hidden;
  scheduleRegions();
}
function showVoiceSettings(value) {
  const changedLanguage = value.language !== voiceSettings.language;
  const changedReplay = value.replayAvailable !== voiceSettings.replayAvailable;
  voiceSettings = value;
  if (changedLanguage && companionSettings.wakeSound === 'voice')
    wakeFeedback.configure(companionSettings, () => api.wakeAudio());
  renderVoiceButton();
  renderVoiceSetupWarning();
  if (!value.enabled || value.error || value.language === 'off') voicePlayer.stop();
  voiceVolumeMenu.show(value);
  if (changedReplay) subtitleController.render();
}
function stopReply() {
  callSpeechRequest = null;
  voicePlayer.stop();
  api.stopVoice().catch(() => {});
  if (activeTurnId) api.cancel(activeTurnId).catch(() => notice('The reply could not be stopped.'));
}

function portraitContentBounds(frame) {
  return {
    x: frame.x + 12,
    y: frame.y + 14,
    width: Math.max(1, frame.width - 24),
    height: Math.max(1, frame.height - 44),
  };
}

function avatarViewport(frame = document.getElementById('portrait-panel').getBoundingClientRect()) {
  const { x, y, width, height } = portraitContentBounds(frame);
  const origin = document.getElementById('companion').getBoundingClientRect();
  return {
    x: x - origin.x,
    y: y - origin.y,
    width,
    height,
    baseSize: Math.min(430, width, height),
    spriteScale: avatarScale,
    centerFaces: true,
  };
}

function updateAvatarScale() {
  const percent = companionSettings?.avatarSizePercent ?? AVATAR_SIZE_PERCENT.default;
  const scale = avatarDisplayScale * (percent / 100);
  if (avatarScale === scale) return;
  if (!placementReady || avatarDetachPhase !== 'attached') {
    avatarScale = scale;
    return;
  }

  endSpriteDrag();
  cancelAvatarZoom(true);
  cancelAvatarCentering();
  const frame = portraitWave.image ? frameCatalog.get('neutral') : renderedFrame;
  const face = poseLandmarks(frame?.id)?.face;
  const previousFace =
    avatarPlacement.framing !== 'full' && frame?.id !== 'pose-sleep'
      ? avatarFacePoint(avatarPlacement, avatarViewport(), frame, face)
      : null;
  avatarScale = scale;
  if (previousFace) {
    const viewport = avatarViewport();
    const nextFace = avatarFacePoint(avatarPlacement, viewport, frame, face);
    avatarPlacement = moveAvatar(
      avatarPlacement,
      viewport,
      previousFace.x - nextFace.x,
      previousFace.y - nextFace.y,
    );
  }
  redrawAvatar();
  signalFx?.invalidate();
}

function avatarClipBounds(frame = document.getElementById('portrait-panel').getBoundingClientRect()) {
  if (characterRig !== 'mesh3d') return portraitContentBounds(frame);
  // End the 3D image under the visible stroke, including the frame's fractional inset.
  const outline = document
    .querySelector('#portrait-panel > .panel-frame > .panel-outline')
    ?.getBoundingClientRect();
  return outline?.width > 0 && outline.height > 0 ? outline : frame;
}

function avatarClip(rect) {
  return clippedAvatarRect(
    rect,
    { width: innerWidth, height: innerHeight },
    avatarClipBounds(),
  );
}

function avatarHitRegion(rect) {
  const sprite = avatarClip(rect);
  if (!sprite) return null;
  sprite.enabled =
    presence.snapshot().expanded &&
    avatarDetachPhase === 'attached' &&
    (!startupIntro?.pending || presence.sleeping) &&
    !startupIntro?.active &&
    !document.body.dataset.avatarArriving;
  if (sprite.enabled && characterRig !== 'mesh3d' && document.body.dataset.crt === 'webgl')
    sprite.lens = { ...avatarClipBounds(), curve: CRT_CURVATURE };
  return sprite;
}

function currentAvatarFrameId() {
  return director ? renderedFrame?.id : undefined;
}

function avatarGeometry() {
  const { x, y, width, height } = elements['sprite-region'].getBoundingClientRect();
  const rect = { x, y, width, height };
  const clip = avatarClip(rect);
  return clip && { rect, clip: { x: clip.x, y: clip.y, width: clip.width, height: clip.height } };
}

function avatarDepartureGeometry() {
  startupIntro?.cancel();
  cancelAvatarCentering();
  cancelAvatarZoom();
  const frameId = currentAvatarFrameId();
  if (avatarDetachPhase !== 'attached' || !frameId || document.body.dataset.avatarArriving)
    return null;
  presence.touch();
  endSpriteDrag();
  const geometry = avatarGeometry();
  return geometry && { frameId, ...geometry };
}

globalThis.capriAvatarDepartureGeometry = () => {
  if (avatarDetachPhase !== 'attached' || !currentAvatarFrameId()) return null;
  if (document.body.dataset.presence !== 'portrait') {
    presence.reveal();
    const { dataset } = document.body;
    dataset.avatarMeasuring = 'true';
    dataset.presence = 'portrait';
    try {
      redrawAvatar();
      return avatarDepartureGeometry();
    } finally {
      delete dataset.avatarMeasuring;
    }
  }
  return avatarDepartureGeometry();
};

globalThis.capriAvatarReturnGeometry = (drop) => {
  if (avatarDetachPhase !== 'detached') return null;
  const { dataset } = document.body;
  const { presence: previousPresence, avatarDock } = dataset;
  const previousPlacement = avatarPlacement;
  // Measure the expanded portrait without presenting it while the avatar is outside.
  dataset.avatarMeasuring = 'true';
  dataset.presence = 'portrait';
  delete dataset.avatarDock;
  try {
    redrawAvatar();
    // The teleport and home renderer must agree on the centered arrival,
    // including a return by button rather than only a drag-and-drop return.
    avatarPlacement = centeredHomePlacement();
    redrawAvatar();
    const geometry = avatarGeometry();
    return geometry && { ...geometry, layout: avatarPlacement };
  } finally {
    avatarPlacement = previousPlacement;
    dataset.presence = previousPresence;
    if (avatarDock) dataset.avatarDock = avatarDock;
    redrawAvatar();
    delete dataset.avatarMeasuring;
  }
};

function updateAvatarDetachButton() {
  const attached = avatarDetachPhase === 'attached';
  const outside = !attached && avatarDetachPhase !== 'leaving';
  const label = ui.text(outside ? 'Return to frame' : 'Leave frame');
  avatarDetachButton.title = label;
  avatarDetachButton.setAttribute('aria-label', label);
  avatarDetachButton.disabled =
    avatarDetachPending ||
    Boolean(document.body.dataset.avatarArriving) ||
    (outside ? avatarDetachPhase !== 'detached' : !attached || !currentAvatarFrameId());
  const hide = document.getElementById('hide');
  hide.title = ui.text(attached ? 'Hide to tray' : 'Hide interface');
  hide.setAttribute('aria-label', ui.text(attached ? 'Hide Capri to tray' : 'Hide interface'));
  hide.disabled =
    avatarDetachPending ||
    Boolean(document.body.dataset.avatarArriving) ||
    (!attached && avatarDetachPhase !== 'detached');
}

function updateAvatarDetachPhase(phase) {
  if (
    !['attached', 'leaving', 'detached', 'teleporting', 'returning'].includes(phase) ||
    phase === avatarDetachPhase
  )
    return;
  const returning = avatarDetachPhase === 'returning' && phase === 'attached';
  cancelAvatarCentering();
  avatarDetachPhase = phase;
  characterMesh?.setSuspended(phase === 'detached' || phase === 'teleporting');
  if (phase !== 'attached') portraitWave.stop();
  desktopCue = undefined;
  desktopStatus = undefined;
  subtitleController.render();
  publishDesktopStatus();
  headpat.clear();
  const body = document.body;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  body.dataset.avatarDetach = phase;
  if (phase === 'attached') delete body.dataset.avatarDock;
  else {
    endSpriteDrag();
    if (phase !== 'leaving' || reduced) body.dataset.avatarDock = 'compact';
  }
  body.removeAttribute('data-avatar-arriving');
  if (returning) {
    presence.reveal();
    body.dataset.presence = 'portrait';
    if (!reduced && characterRig !== 'mesh3d') body.dataset.avatarArriving = 'true';
  }
  if (phase === 'attached') {
    redrawAvatar();
    centerHomeAvatar({ immediate: returning });
  }
  frameTicket++;
  wantedFrame = '';
  updateAvatarDetachButton();
  scheduleRegions();
}

function publishDesktopStatus() {
  if (avatarDetachPhase === 'attached') return;
  const { label, color } = SIGNAL_STATES[presence.snapshot().state];
  const text = signalLabel(label);
  const sleeping = avatarTapsSleeping(power.phase, backend.phase);
  const motion = characterRig === 'mesh3d' || billArt(elements.sprite.src) ? meshDialogueMode() : undefined;
  const speaking = characterRig === 'mesh3d' && presence.speaking;
  if (
    desktopStatus?.text === text &&
    desktopStatus.color === color &&
    desktopStatus.language === ui.language &&
    desktopStatus.sleeping === sleeping && desktopStatus.motion === motion &&
    desktopStatus.speaking === speaking
  )
    return;
  desktopStatus = { text, color, language: ui.language, sleeping, motion, speaking };
  void api.avatarStatus({ text, color, motion, speaking }).catch(() => {});
}
function signalLabel(label, microphone = microphoneClient.state) {
  if (label !== 'Say {name}') return ui.text(label);
  const name = microphone?.wakeName ?? (characterRig === 'mesh3d' ? 'Johnny' : characterName);
  return name === 'Capri' ? ui.text('SAY CAPRI') : ui.text(label, { name }).toLocaleUpperCase();
}

avatarDetachButton.addEventListener('click', async () => {
  if (avatarDetachButton.disabled) return;
  const leaving = avatarDetachPhase === 'attached';
  if (leaving && !presence.snapshot().expanded) return;
  avatarDetachPending = true;
  updateAvatarDetachButton();
  try {
    const geometry = leaving ? avatarDepartureGeometry() : undefined;
    if (leaving && !geometry) return;
    if (!(await api.windowAction(leaving ? 'leave-frame' : 'return-to-frame', geometry)))
      notice('Could not teleport Capri.');
  } catch {
    notice('Could not teleport Capri.');
  } finally {
    avatarDetachPending = false;
    updateAvatarDetachButton();
  }
});
document.getElementById('portrait-panel').addEventListener('animationend', (event) => {
  if (event.animationName === 'avatar-frame-leave' && avatarDetachPhase === 'leaving') {
    document.body.dataset.avatarDock = 'compact';
    scheduleRegions();
  }
});
for (const eventName of ['animationend', 'animationcancel']) {
  document.body.addEventListener(eventName, (event) => {
    if (event.target !== document.body || event.animationName !== 'avatar-frame-return') return;
    delete document.body.dataset.avatarArriving;
    updateAvatarDetachButton();
    scheduleRegions();
  });
}

function redrawAvatar() {
  document.body.style.setProperty(
    '--dock-height',
    `${Math.round(document.getElementById('input-dock').getBoundingClientRect().height)}px`,
  );
  const frame = document.getElementById('portrait-panel').getBoundingClientRect();
  const viewport = avatarViewport(frame);
  const frameArt = portraitWave.image ? frameCatalog.get('neutral') : renderedFrame;
  const placement = displayedAvatarPlacement(viewport, frameArt);
  const rect =
    frameArt?.id === 'pose-sleep'
      ? sleepingAvatarRect(viewport, frameArt.visibleBounds, avatarPlacement.zoom)
      : director
        ? registeredAvatarRect(placement, viewport, frameArt)
        : avatarRect(placement, viewport);
  const layer = document.getElementById('avatar-viewport');
  const bounds = layer.getBoundingClientRect();
  const clip = avatarClipBounds(frame);
  const viewportStyle = layer.style;
  viewportStyle.clipPath = `inset(${clip.y - bounds.y}px ${bounds.right - clip.x - clip.width}px ${bounds.bottom - clip.y - clip.height}px ${clip.x - bounds.x}px)`;
  if (document.body.dataset.avatarArriving) {
    viewportStyle.setProperty(
      '--avatar-frame-center',
      `${frame.y - bounds.y + frame.height / 2}px`,
    );
    viewportStyle.setProperty('--avatar-frame-reach', `${frame.height / 2 + 20}px`);
  }
  const style = elements['sprite-region'].style;
  style.left = `${rect.x}px`;
  style.top = `${rect.y}px`;
  style.width = `${rect.width}px`;
  style.height = `${rect.height}px`;
  if (renderedFrame?.id === 'pose-sleep') {
    const dreams = document.getElementById('sleep-indicator').style;
    dreams.left = style.left;
    dreams.top = style.top;
    dreams.width = style.width;
    dreams.height = style.height;
  }
  elements['sprite-region'].dataset.zoom = String(avatarPlacement.zoom);
  scheduleRegions();
}

function displayedAvatarPlacement(viewport, frame = renderedFrame) {
  return avatarPlacement.framing === 'full'
    ? fitAvatarLayout(avatarPlacement, viewport, frame, poseLandmarks(frame?.id)?.face)
    : avatarPlacement;
}

function centeredHomePlacement() {
  if (avatarPlacement.framing === 'full') return avatarPlacement;
  const frame =
    renderedFrame?.id === 'pose-sleep' ? frameCatalog.get(director?.base?.frameId) : renderedFrame;
  return centerAvatarFace(
    avatarPlacement,
    avatarViewport(),
    frame,
    poseLandmarks(frame?.id)?.face,
  );
}

function cancelAvatarCentering() {
  cancelInterfaceFrame(avatarCenterFrame);
  avatarCenterFrame = 0;
  delete document.body.dataset.avatarCentering;
}

function centerHomeAvatar({ immediate = false } = {}) {
  cancelAvatarCentering();
  if (
    !placementReady ||
    !director ||
    spriteDrag ||
    avatarZoom ||
    avatarPlacement.framing === 'full' ||
    avatarDetachPhase !== 'attached'
  )
    return;
  const from = { ...avatarPlacement };
  const target = centeredHomePlacement();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  if (immediate || reduced.matches || Math.hypot(target.x - from.x, target.y - from.y) < 0.0001) {
    avatarPlacement = target;
    redrawAvatar();
    signalFx?.invalidate();
    return;
  }
  const started = performance.now();
  document.body.dataset.avatarCentering = 'true';
  const step = (now) => {
    if (spriteDrag || avatarDetachPhase !== 'attached') {
      cancelAvatarCentering();
      return;
    }
    // Re-evaluate the destination while the home frame unfolds or resizes.
    const to = centeredHomePlacement();
    const progress = reduced.matches ? 1 : Math.min(1, Math.max(0, (now - started) / 320));
    const ease = 1 - (1 - progress) ** 3;
    avatarPlacement = {
      x: from.x + (to.x - from.x) * ease,
      y: from.y + (to.y - from.y) * ease,
      zoom: from.zoom,
    };
    redrawAvatar();
    signalFx?.invalidate();
    if (progress < 1) avatarCenterFrame = requestInterfaceFrame(step);
    else cancelAvatarCentering();
  };
  avatarCenterFrame = requestInterfaceFrame(step);
}

function setPlacement(value, persist = true) {
  cancelAvatarCentering();
  cancelAvatarZoom();
  presence.touch();
  avatarPlacement = validateAvatarLayout(value);
  redrawAvatar();
  if (persist) savePlacement();
}

function savePlacement() {
  api.setAvatarLayout(avatarPlacement).catch(() => notice('Could not save Capri’s placement.'));
}

function cancelAvatarZoom(save = false) {
  if (!avatarZoom) return;
  cancelInterfaceFrame(avatarZoom.frame);
  const { persist } = avatarZoom;
  avatarZoom = null;
  if (save && persist) savePlacement();
}

function animateAvatarZoom(target, { from = avatarPlacement, anchor, persist = false } = {}) {
  cancelAvatarZoom();
  cancelAvatarCentering();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) {
    setPlacement(target, persist);
    return;
  }
  presence.touch();
  const transition = { target, persist, frame: 0 };
  const started = performance.now();
  const step = (now) => {
    if (avatarZoom !== transition) return;
    const progress = Math.min(1, Math.max(0, (now - started) / 170));
    const ease = 1 - (1 - progress) ** 3;
    const zoom = from.zoom + (target.zoom - from.zoom) * ease;
    avatarPlacement =
      progress === 1
        ? target
        : anchor
          ? zoomAvatar(from, avatarViewport(), zoom, anchor)
          : {
              ...target,
              x: from.x + (target.x - from.x) * ease,
              y: from.y + (target.y - from.y) * ease,
              zoom,
            };
    redrawAvatar();
    signalFx?.invalidate();
    if (progress < 1) transition.frame = requestInterfaceFrame(step);
    else {
      avatarZoom = null;
      if (persist) savePlacement();
    }
  };
  avatarZoom = transition;
  transition.frame = requestInterfaceFrame(step);
}

function changeZoom(factor, anchor) {
  if (!placementReady || spriteDrag) return;
  const origin = document.getElementById('companion').getBoundingClientRect();
  const point = { x: anchor.x - origin.x, y: anchor.y - origin.y };
  const viewport = avatarViewport();
  const from = displayedAvatarPlacement(viewport);
  const pending = avatarZoom?.persist ? avatarZoom.target.zoom : from.zoom;
  const target = zoomAvatar(from, viewport, pending * factor, point);
  if (target.zoom !== pending) animateAvatarZoom(target, { from, anchor: point, persist: true });
}

function startSpriteDrag(event) {
  if (event.button !== 0 || !placementReady || dragPointer !== null || spriteDrag) return;
  const frameId = currentAvatarFrameId() ?? avatars.get(elements.sprite.dataset.avatar)?.frameId;
  if (!frameId || avatarDetachPhase !== 'attached' || !presence.snapshot().expanded) return;
  cancelAvatarCentering();
  cancelAvatarZoom(true);
  const target = elements['sprite-region'];
  const sprite = avatarHitRegion(target.getBoundingClientRect());
  if (!sprite?.enabled) return;
  const point = { x: event.clientX, y: event.clientY };
  const meshPart = characterMesh?.pick(point);
  event.preventDefault();
  target.setPointerCapture(event.pointerId);
  const viewport = avatarViewport();
  const gesture = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    sample: screenSample({ x: event.clientX, y: event.clientY }, sprite.lens),
    lens: sprite.lens,
    layout: displayedAvatarPlacement(viewport),
    viewport,
    started: performance.now(),
    accepted: false,
    moved: false,
  };
  spriteDrag = gesture;
  api
    .startAvatarDrag({ frameId, sprite, point, ...(meshPart !== undefined && { meshPart }) })
    .then((accepted) => {
      if (spriteDrag !== gesture) return;
      if (!accepted) {
        endSpriteDrag();
        return;
      }
      gesture.accepted = true;
      if (gesture.released) endSpriteDrag(gesture.released);
      else if (gesture.last) moveSprite(gesture.last);
    })
    .catch(() => {
      if (spriteDrag === gesture) endSpriteDrag();
    });
}

function moveSprite(event) {
  const gesture = spriteDrag;
  if (!gesture || event.pointerId !== gesture.pointerId) return;
  if (performance.now() - gesture.started > 30000) {
    endSpriteDrag();
    return;
  }
  const dx = event.clientX - gesture.x;
  const dy = event.clientY - gesture.y;
  gesture.moved ||= Math.hypot(dx, dy) >= 5;
  if (!gesture.accepted) {
    gesture.last = event;
    return;
  }
  if (!gesture.moved) return;
  headpat.clear();
  elements['sprite-region'].dataset.dragging = 'true';
  const sample = screenSample({ x: event.clientX, y: event.clientY }, gesture.lens);
  setPlacement(
    moveAvatar(
      gesture.layout,
      gesture.viewport,
      sample.x - gesture.sample.x,
      sample.y - gesture.sample.y,
    ),
    false,
  );
}

function endSpriteDrag(event = {}) {
  const gesture = spriteDrag;
  if (!gesture || (event.pointerId !== undefined && event.pointerId !== gesture.pointerId)) return;
  if (event.type === 'lostpointercapture' && gesture.released) return;
  const released = event.type === 'pointerup';
  if (released) {
    moveSprite(event);
    if (spriteDrag !== gesture) return;
    if (!gesture.accepted) {
      gesture.released = event;
      return;
    }
  }
  const click = released && !gesture.moved;
  if (click) lastSpriteTap = { x: gesture.x, y: gesture.y };
  spriteDrag = null;
  const target = elements['sprite-region'];
  target.dataset.dragging = 'false';
  if (target.hasPointerCapture(gesture.pointerId)) target.releasePointerCapture(gesture.pointerId);
  const point = click ? { x: event.clientX, y: event.clientY } : undefined;
  const drop = released && gesture.moved ? { x: event.clientX, y: event.clientY } : undefined;
  if (gesture.accepted && gesture.moved) setPlacement(avatarPlacement);
  void api.endAvatarDrag({ click, point, drop }).catch(() => {});
}

function showAvatarTap(count, tone) {
  if (avatarDetachPhase !== 'attached' || !lastSpriteTap) return;
  const target = document.getElementById('avatar-viewport');
  const box = target.getBoundingClientRect();
  showAvatarTapEffect(target, {
    x: lastSpriteTap.x - box.x,
    y: lastSpriteTap.y - box.y,
    count,
    tone,
  });
  lastSpriteTap = null;
}

function subtitlePlayback(event) {
  if (event.type === 'started') replyVisibility.expectSpeech(event.turnId);
  subtitleController.playback(event);
}
function renderSubtitle() {
  subtitleController.render();
}
function showSubtitles(message, reset = false) {
  subtitleController.update(message, reset);
  if (message && (!activeTurnId || message.turnId === activeTurnId))
    replyVisibility.update(
      message,
      Boolean(
        voiceSettings.enabled &&
          !voiceSettings.error &&
          voiceSettings.language !== 'off' &&
          voicePlayer.turnId === message.turnId,
      ),
    );
}
function stepSubtitle(direction) {
  replyVisibility.reveal();
  subtitleController.step(direction);
}

async function setHistory(open) {
  if (open && !(await mayLeaveSettings(null))) return false;
  replyVisibility.hold('history', open);
  api.interfaceBusy(open).catch(() => {});
  presence.touch();
  if (open) presence.reveal();
  if (open) document.getElementById('dimming-panel').hidden = true;
  if (open) for (const p of document.querySelectorAll('.preferences-panel')) p.hidden = true;
  elements['history-panel'].hidden = !open;
  elements['history-toggle'].setAttribute('aria-expanded', String(open));
  elements['history-toggle'].setAttribute(
    'aria-label',
    ui.text(open ? 'Close conversation history' : 'Open conversation history'),
  );
  subtitleController.activity();
  if (open) {
    revealPanel(elements['history-panel'], { duration: 220 });
    followOutput = true;
    for (const message of messages.values()) renderHistoryMessage(message);
    scrollToLatest();
    elements['history-close'].focus({ preventScroll: true });
  } else {
    messageViews.clear();
    elements.messages.replaceChildren();
    elements['history-toggle'].focus({ preventScroll: true });
  }
  scheduleRegions();
}

async function setDimmingPanel(open) {
  if (open) {
    await api.openSettings('dimming');
    return;
  }
  if (open && !(await mayLeaveSettings(null))) return false;
  if (open) presence.reveal();
  if (open && !elements['history-panel'].hidden) setHistory(false);
  if (open) for (const p of document.querySelectorAll('.preferences-panel')) p.hidden = true;
  document.getElementById('dimming-panel').hidden = !open;
  api.interfaceBusy(open).catch(() => {});
  if (open) document.getElementById('dimming-level').focus();
  else document.getElementById('settings-open')?.focus();
  scheduleRegions();
}

function showDimmingSettings(value) {
  value = validateDimming(value);
  dimmingMask.configure(value);
  document.getElementById('dimming-enabled').checked = value.enabled;
  document.getElementById('dimming-level').value = String(value.level);
  document.getElementById('dimming-softness').value = String(value.softness);
  refreshDimmingLabels();
  scheduleRegions();
}

function refreshDimmingLabels() {
  const level = Number(document.getElementById('dimming-level').value),
    softness = document.getElementById('dimming-softness');
  document.getElementById('dimming-level-value').textContent = new Intl.NumberFormat(ui.language, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(level / 100);
  const softnessText = new Intl.NumberFormat(ui.language, {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(dimmingFeatherRatio(Number(softness.value)));
  document.getElementById('dimming-softness-value').textContent = softnessText;
  softness.setAttribute('aria-valuetext', softnessText);
}

function updateDimming() {
  const value = {
    enabled: document.getElementById('dimming-enabled').checked,
    level: Number(document.getElementById('dimming-level').value),
    softness: Number(document.getElementById('dimming-softness').value),
  };
  showDimmingSettings(value);
  api.setDimming(value).catch(() => notice('Screen dimming could not be updated.'));
}

let lastDraftBusy = false;
const inputHeightLimit = (height) => (height <= 400 ? 29 : height <= 540 ? 48 : 67);
function composerHeightLimit() {
  const height = replyLayout.hasAttribute('data-vertical-portrait')
    ? compactReplyHeight(innerHeight)
    : innerHeight;
  return inputHeightLimit(height);
}
function sizeInput() {
  const busy = Boolean(
    elements.message.value.trim() ||
      attachmentComposer?.items.length ||
      attachmentComposer?.pending,
  );
  if (busy !== lastDraftBusy) {
    lastDraftBusy = busy;
    api.draftState(busy).catch(() => {});
  }
  elements.message.style.height = '29px';
  const maximum = composerHeightLimit();
  if (elements.message.value && maximum > 29)
    elements.message.style.height = `${Math.max(29, Math.min(maximum, elements.message.scrollHeight))}px`;
  scheduleRegions();
}

function setAvatarExpression(label) {
  avatarExpression = label;
  const localized = label
    .split(' · ')
    .map((part) => languagePanel.characterId === 'bill-cipher' ? billLabel(part, ui.language) : part)
    .map((part) => ui.text(part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' · ');
  elements['avatar-expression'].textContent = localized;
  elements.sprite.alt = `${characterName} — ${localized}`;
}

function setPacketInput(text = '', prompt = '') {
  packetPrompt = prompt;
  elements['last-input'].textContent = prompt ? ui.text(prompt) : text;
}

function setPacketOrigin(origin) {
  packetOrigin =
    {
      initiative: 'CAPRI // INITIATIVE',
      screen: 'YOU // SNAPSHOT',
      'avatar-click': 'CAPRI',
      'chess-reaction': 'Chess',
    }[origin] ?? 'YOU';
  packetOriginLabel.textContent = ui.text(packetOrigin);
}

async function showAvatar(selection) {
  if (!catalogReady) {
    if (!queuedSelection || selection.revision >= queuedSelection.revision)
      queuedSelection = selection;
    return;
  }
  const sprite = avatars.get(selection.id);
  if (!sprite || !Number.isSafeInteger(selection.revision) || selection.revision < avatarRevision)
    return;
  avatarRevision = selection.revision;
  const epoch = characterEpoch;
  const attempt = characterFrameAttempt;
  const isCurrent = () =>
    epoch === characterEpoch && attempt === characterFrameAttempt && selection.revision === avatarRevision;
  try {
    if (frameImages) await frameImages.get(sprite.frameId, avatarPalette);
    else await decodedImages.get(sprite.id, avatarPalette);
    if (!isCurrent()) return;
    if (!(await api.avatarReady({ id: sprite.id, revision: selection.revision, characterEpoch: epoch, characterFrameAttempt: attempt })))
      return;
    if (!isCurrent()) return;
    if (characterRig === 'mesh3d') {
      const frame = frameCatalog.get(sprite.frameId);
      if (!frame || !(await api.avatarFrameReady({ id: frame.id, revision: selection.revision, sequence: ++frameSequence, characterEpoch: epoch, characterFrameAttempt: attempt })) || !isCurrent()) return;
      renderedFrame = frame;
      elements.sprite.src = frame.url;
      Object.assign(elements.sprite.dataset, { avatar: sprite.id, frame: frame.id, pose: frame.pose, framePose: frame.pose, expression: sprite.expression });
      setAvatarExpression(sprite.label);
      updateAvatarDetachButton();
      return true;
    }
    // Every PNG uses the same full canvas and ground anchor. Never fit to its
    // visible bounds: future body poses must retain their natural placement.
    if (!director) elements.sprite.src = withArtKey(sprite.url, avatarPalette);
    if (!director) {
      elements.sprite.dataset.avatar = sprite.id;
      elements.sprite.dataset.pose = sprite.pose;
      elements.sprite.dataset.expression = sprite.expression;
      if (avatarDetachButton.disabled && !avatarDetachPending) updateAvatarDetachButton();
    }
    setAvatarExpression(sprite.label);
    if (director) {
      director.select(sprite.id, selection.revision, performance.now());
      const animation = director.sequence;
      for (const frame of animation?.frames ?? []) frameImages.get(frame.id, avatarPalette).catch(() => {});
      if (animation?.effect) frameImages.get(animation.effect.id, avatarPalette).catch(() => {});
      wantedFrame = '';
      frameTicket++;
      animateCharacter(
        performance.now(),
        presence.snapshot(),
        matchMedia('(prefers-reduced-motion: reduce)').matches,
      );
    }
    if (presence.expanded) presence.burst();
    return true;
  } catch {
    if (!isCurrent()) return;
    notice('An expression could not be loaded. Keeping the current sprite.');
    if (elements.sprite.dataset.avatar !== sprite.id && !reportedImageFailures.has(sprite.id)) {
      reportedImageFailures.add(sprite.id);
      api.avatarFailed({ id: sprite.id, revision: selection.revision, characterEpoch: epoch }).catch(() => {});
    }
  }
}

function applyAvatarPalette(colors) {
  const next = characterRig === 'capri' ? avatarArtKey(colors) : '';
  if (next === avatarPalette) return;
  avatarPalette = next;
  if (!catalogReady) return;
  portraitWave.stop();
  if (startupIntro?.active) startupIntro.cancel();
  wantedFrame = '';
  const ticket = ++frameTicket;
  if (director) {
    animateCharacter(performance.now(), presence.snapshot(), false);
  } else {
    const id = elements.sprite.dataset.avatar;
    void decodedImages.get(id, next).then((image) => {
      if (ticket !== frameTicket || elements.sprite.dataset.avatar !== id) return;
      elements.sprite.src = image.src;
      redrawAvatar();
    }).catch(() => {});
  }
}

let poseSettle;
let avatarVisemes = new AvatarVisemes();
const portraitMouth = new AvatarMouthLayer(elements.sprite);
const portraitHat = santaPoster(elements.sprite, () => characterRig === 'capri' && renderedFrame?.id);
const portraitTexture = new SantaTexture();
elements.sprite.addEventListener('load', portraitHat);
watchSantaHat(() => {
  portraitHat();
  signalFx?.invalidate();
  scheduleRegions();
});
const portraitWave = new AvatarWave(elements['sprite-region'], {
  canPlay: () => characterRig !== 'neutral' && avatarDetachPhase === 'attached' && !presence.sleeping && !spriteDrag,
  getArtKey: () => artKeyFromUrl(elements.sprite.currentSrc),
  isMannequin: () => characterRig === 'mannequin',
  onChange: () => {
    if (portraitWave.image) presence.reveal();
    redrawAvatar();
    signalFx?.invalidate();
  },
});
function currentAvatarImage() {
  if (characterMesh && !characterMesh.canvas.hidden) return characterMesh.canvas;
  const animation = startupIntro?.texture ?? portraitWave.image;
  if (animation) return animation;
  const source = billTexture ?? portraitMouth.image(elements.sprite);
  const body = musicPose.image(source, currentMusicMotion);
  return body === source && characterRig === 'capri'
    ? portraitTexture.compose(source, renderedFrame?.id)
    : body;
}

const cameraPublisher = new CameraFramePublisher({
  image: () => characterMesh && !characterMesh.canvas.hidden ? characterMesh.cameraImage() : currentAvatarImage(),
  breathScale: () =>
    cameraBreathScale(elements.sprite, elements.sprite.dataset.frame === 'pose-sleep'),
  send: (frame) => api.publishCameraFrame(frame),
  sendPreview: (frame) => api.publishCameraPreview(frame),
  loadBackground: (revision) => api.callCameraBackgroundImage(revision),
});
window.addEventListener('pagehide', () => cameraPublisher.stop(), { once: true });
let billExpression, billTouchReaction, billVisuals, billLoading, nextBillGlitch;
let activeBillBurst = null, composeBill, billTexture, billIdle;
function setBillTexture(texture) {
  if (texture === billTexture) return;
  billTexture?.remove();
  billTexture = texture;
  if (texture) elements['sprite-region'].append(texture);
}

// A missing optional character module must not block bootstrap or other characters.
function loadBillVisuals() {
  billLoading ??= import('./bill-visuals.mjs').then(module => {
    nextBillGlitch = module.billGlitchSequence();
    billIdle = module.createBillIdle();
    billVisuals = module;
    document.body.dataset.billVisuals = 'ready';
    signalFx?.invalidate();
    return module;
  }).catch(error => {
    document.body.dataset.billVisuals = 'failed';
    console.error('Bill visuals unavailable', error);
    return null;
  });
  return billLoading;
}
let mouthShape = 'closed',
  desktopMouth,
  reportedAvatarFace;
function animateCharacter(now, snapshot, reduced, retryPalette = true) {
  if (!catalogReady) return;
  if (activeBillBurst && (!snapshot.expanded || avatarDetachPhase !== 'attached' ||
      !billVisuals?.billMotionAllowed(reduced) || startupIntro?.active)) {
    activeBillBurst = null;
  }
  if (
    avatarDetachPhase !== 'attached' &&
    companionSettings?.detachedStyle === 'dialogue' &&
    !cameraPublisher.wantsFrame
  )
    return;
  if (startupIntro?.active && presence.sleeping) startupIntro.cancel();
  if (startupIntro?.active) {
    musicNotes?.clear();
    startupIntro.tick(now);
    return;
  }
  const detached = avatarDetachPhase === 'detached';
  mouthShape = avatarVisemes.sample(
    now,
    presence.speaking && !presence.sleeping,
    voicePlayer.level,
  );
  if (detached && billArt(elements.sprite.src)) publishDesktopStatus();
  if (detached && desktopMouth !== mouthShape) {
    desktopMouth = mouthShape;
    api.avatarMouth(mouthShape).catch(() => {});
  } else if (!detached) desktopMouth = undefined;
  if (characterRig === 'mesh3d') {
    if (detached) publishDesktopStatus();
    return;
  }
  if (!director || (!detached && avatarDetachPhase !== 'attached')) {
    musicNotes?.clear();
    return;
  }
  const state = director.tick(now, {
    expanded: detached || snapshot.expanded || cameraPublisher.wantsFrame,
    active: Boolean(activeTurnId),
    typing: Boolean(elements.message.value.trim() || microphoneText),
    speaking: presence.speaking,
    dragging: Boolean(spriteDrag || dragPointer !== null),
    heldFrame: avatarDetachPhase === 'attached' ? headpat.frameId : null,
    musicListening: tapReaction.level !== 3 && musicAnimationReady(musicState),
    reduced: reduced || startupIntro?.pending,
    sleeping: presence.sleeping,
  });
  if (!state) return;
  const tapFace = !detached && !presence.sleeping ? tapReaction.face(now, reduced) : null;
  const expression = detached
    ? state.expression
    : presence.sleeping
      ? 'idle-blink_closed'
      : (tapFace?.expression ?? headpat.expression ?? state.expression);
  const clip = tapFace
    ? (tapFace.clip ?? (!reduced && state.clip?.id === 'blink' ? state.clip : null))
    : reduced || (!detached && (presence.sleeping || headpat.expression)) ? null : state.clip;
  if (presence.sleeping || now >= billTouchReaction?.until) billTouchReaction = null;
  billExpression = billArt(elements.sprite.src) ? (billTouchReaction?.expression ?? state.expression) : null;
  const sharedExpression = billTouchReaction?.expression ?? (tapFace ? state.expression : expression);
  const sharedClip = !tapFace && clip?.id !== 'blink' ? clip : null;
  const faceKey = [avatarDetachPhase, sharedExpression, sharedClip?.id, sharedClip?.start].join(':');
  if (faceKey !== reportedAvatarFace) {
    reportedAvatarFace = faceKey;
    api
      .avatarFace({
        expression: sharedExpression,
        clip: sharedClip?.id ?? null,
        startedAt: sharedClip ? Date.now() - Math.round(now - sharedClip.start) : 0,
      })
      .catch(() => {});
  }
  if (!detached)
    portraitMouth.update(elements.sprite, mouthShape, renderedFrame?.id, expression, clip, now);
  const frameId = renderedFrame?.id;
  const musicActive = Boolean(
    frameId &&
      (snapshot.expanded || cameraPublisher.wantsFrame) &&
      frameId !== 'pose-sleep' &&
      !presence.sleeping &&
      tapReaction.level !== 3 &&
      musicAnimationReady(musicState) &&
      !portraitWave.image &&
      !activeTurnId &&
      !elements.message.value.trim() &&
      !microphoneText &&
      !startupIntro?.pending &&
      !headpat.frameId,
  );
  if (musicActive) {
    state.activity = 'Music listening';
    state.effect = null;
  }
  currentMusicMotion = musicAnimation.sample(now, {
    active: musicActive && avatarDetachPhase === 'attached',
    strength: musicState.energy,
    autoBpm: musicState.settings.autoBpm !== false,
    tempo: musicState.tempo ?? 0,
    tempoConfidence: musicState.tempoConfidence ?? 0,
    beatAt: musicState.beatAt ?? 0,
    reduced,
    frameId,
  });
  if (characterRig === 'mannequin')
    currentMusicMotion = { ...currentMusicMotion, mannequin: true, channels: null, anchor: renderedFrame?.anchor };
  if (musicState.settings.motion === false || frameId === 'pose-sleep')
    currentMusicMotion = { ...currentMusicMotion, channels: null, angle: 0, dy: 0 };
  const spriteRegion = elements['sprite-region'];
  if (
    document.body.dataset.crt !== 'webgl' &&
    !portraitWave.image &&
    (currentMusicMotion.channels || currentMusicMotion.angle) &&
    snapshot.expanded &&
    elements.sprite.complete &&
    elements.sprite.naturalWidth
  ) {
    const source = billTexture ?? portraitMouth.image(elements.sprite);
    const body = musicPose.image(source, currentMusicMotion);
    if (body !== source && body !== portraitBeatBody) {
      portraitBeatBody?.remove();
      portraitBeatBody = body;
      body.className = 'avatar-beat-body';
      body.setAttribute('aria-hidden', 'true');
      spriteRegion.append(body);
    }
    spriteRegion.toggleAttribute('data-beat-body', body !== source);
  } else spriteRegion.removeAttribute('data-beat-body');
  if (avatarDetachPhase === 'attached' && musicState.settings.notes !== false)
    musicNotes?.update(currentMusicMotion, {
      rect: elements.sprite.getBoundingClientRect(),
      clip: document.getElementById('avatar-viewport').getBoundingClientRect(),
    });
  else musicNotes?.clear();
  const effect = document.getElementById('avatar-effect');
  effect.hidden = detached || !state.effect || !snapshot.expanded;
  if (!effect.hidden) {
    const asset = frameCatalog.get(state.effect.id),
      box = elements['sprite-region'].getBoundingClientRect(),
      origin = document.getElementById('companion').getBoundingClientRect();
    const size = (state.effect.width * 1254) / asset.visibleBounds.width,
      progress = state.effect.progress;
    if (effect.src !== asset.url) effect.src = asset.url;
    effect.style.width = effect.style.height = `${size}px`;
    effect.style.left = `${box.x - origin.x + box.width * 0.55 - size / 2 + progress * 28}px`;
    effect.style.top = `${box.y - origin.y + box.height * 0.36 - size / 2 - progress * 35}px`;
    effect.style.opacity = String(Math.sin(progress * Math.PI));
    effect.style.transform = `scale(${0.65 + progress * 0.4})`;
  }
  document.body.dataset.activity = state.activity;
  if (state.frameId === wantedFrame && state.revision === wantedRevision) return;
  wantedFrame = state.frameId;
  wantedRevision = state.revision;
  const ticket = ++frameTicket,
    sequence = ++frameSequence,
    epoch = characterEpoch,
    attempt = characterFrameAttempt,
    frame = frameCatalog.get(state.frameId),
    palette = avatarPalette;
  if (!frame || frame.kind === 'effect') return;
  frameImages
    .get(frame.id, palette)
    .then(async (image) => {
      if (ticket !== frameTicket || state.revision !== avatarRevision) return;
      if (!(await api.avatarFrameReady({ id: frame.id, revision: state.revision, sequence, characterEpoch: epoch, characterFrameAttempt: attempt })))
        return;
      if (ticket !== frameTicket || state.revision !== avatarRevision) return;
      const poseChanged = renderedFrame && frame.pose !== renderedFrame.pose;
      const sleepTransition = frame.id === 'pose-sleep' || renderedFrame?.id === 'pose-sleep';
      const previousFace =
        poseChanged &&
        !sleepTransition &&
        !portraitWave.image &&
        avatarDetachPhase === 'attached' &&
        !spriteDrag &&
        !avatarZoom &&
        avatarPlacement.framing !== 'full'
          ? avatarFacePoint(
              avatarPlacement,
              avatarViewport(),
              renderedFrame,
              poseLandmarks(renderedFrame.id)?.face,
            )
          : null;
      const reviewedTransition =
        poseChanged &&
        [renderedFrame.kind, frame.kind].some((kind) =>
          ['reviewed_pose', 'reviewed_music'].includes(kind),
        );
      if (reviewedTransition) headpat.clear();
      renderedFrame = frame;
      if (previousFace) {
        cancelAvatarCentering();
        const viewport = avatarViewport();
        const nextFace = avatarFacePoint(
          avatarPlacement,
          viewport,
          frame,
          poseLandmarks(frame.id)?.face,
        );
        avatarPlacement = moveAvatar(
          avatarPlacement,
          viewport,
          previousFace.x - nextFace.x,
          previousFace.y - nextFace.y,
        );
      }
      elements.sprite.src = image.src;
      elements.sprite.dataset.avatar = state.choiceId;
      elements.sprite.dataset.pose = avatars.get(state.choiceId)?.pose ?? frame.pose;
      elements.sprite.dataset.expression =
        avatars.get(state.choiceId)?.expression ?? frame.expression;
      elements.sprite.dataset.frame = frame.id;
      elements.sprite.dataset.framePose = frame.pose;
      updateSleepBreathing();
      if (avatarDetachButton.disabled && !avatarDetachPending) updateAvatarDetachButton();
      const activity =
        frameCatalog.get(state.activity)?.label ??
        {
          sleep: 'Sleeping',
          'looking-around': 'Looking around',
        }[state.activity];
      setAvatarExpression(activity ?? avatars.get(state.choiceId)?.label ?? frame.label);
      if (avatarDetachPhase === 'attached') redrawAvatar();
      if (sleepTransition) cancelAvatarCentering();
      else if (poseChanged && avatarDetachPhase === 'attached') centerHomeAvatar();
      signalFx?.invalidate();
      if (reviewedTransition && !reduced && avatarDetachPhase === 'attached') {
        poseSettle?.cancel();
        poseSettle = document
          .getElementById('avatar-viewport')
          .animate([{ opacity: 0.45 }, { opacity: 1 }], {
            duration: 175,
            easing: 'cubic-bezier(.19,.75,.2,1)',
          });
      } else if (poseChanged && !reviewedTransition) presence.burst();
    })
    .catch(() => {
      if (ticket !== frameTicket) return;
      if (retryPalette && palette !== artKeyFromUrl(elements.sprite.currentSrc)) {
        setTimeout(() => {
          if (ticket !== frameTicket) return;
          wantedFrame = '';
          animateCharacter(performance.now(), presence.snapshot(), reduced, false);
        }, 250);
        return;
      }
      wantedFrame = renderedFrame?.id ?? '';
      notice('An animation frame could not be loaded. Keeping the current pose.');
    });
}

function notice(text = '', severity = 'error', { repairCharacter = false } = {}) {
  noticeSource = String(text ?? '').replace(
    /^Error invoking remote method 'capri:[a-z-]+': (?:Error: )?/,
    '',
  );
  if (screenImageWarning(noticeSource)) severity = 'warning';
  noticeCharacterRepair = repairCharacter;
  document.getElementById('notice-message').textContent = ui.text(noticeSource);
  elements.notice.dataset.severity = severity === 'warning' ? 'warning' : 'error';
  document.getElementById('notice-report').hidden = severity === 'warning';
  document.getElementById('notice-repair-character').hidden = !noticeCharacterRepair;
  elements.notice.hidden = !noticeSource;
  scheduleRegions();
}
function showStartupWarning(snapshot) {
  const repairCharacter = snapshot.characters?.entries?.some(
    ({ id, state }) => id === snapshot.characters.active?.characterId && state === 'damaged',
  );
  notice(snapshot.warning, 'error', { repairCharacter });
}
function renderCharacterGraphicsWarning() {
  const software = !character3dEnabled;
  const hidden =
    characterRig !== 'mesh3d' || characterGraphicsDismissed || (!software && !character3dFailed);
  if (!hidden) {
    document.getElementById('character-graphics-message').textContent = software
      ? ui.text(character3dCompatibilityFailed
        ? 'Compatible 3D failed to start. Johnny is using a 2D sprite.'
        : 'Johnny is shown as a 2D sprite while software rendering is on.')
      : ui.language?.startsWith('ru')
        ? '3D недоступно. Проверьте аппаратное ускорение и файлы Джонни в настройках.'
        : '3D unavailable. Check hardware acceleration and Johnny’s character files in Settings.';
    characterGraphicsRestart.hidden = !software || character3dCompatibilityFailed;
    characterGraphicsReport.hidden = software && !character3dCompatibilityFailed;
  }
  if (characterGraphicsWarning.hidden !== hidden) {
    characterGraphicsWarning.hidden = hidden;
    scheduleRegions();
  }
}
const wildTabNotice = document.getElementById('wild-tab-notice');
const wildTabMessage = document.getElementById('wild-tab-message');
const wildTabReaction = document.getElementById('wild-tab-reaction');
const wildTabKeep = document.getElementById('wild-tab-keep');
const wildTabCountdown = document.getElementById('wild-tab-countdown');
let wildPrompt, wildCountdownAnimation;
wildTabKeep.onclick = () => {
  if (wildPrompt) void api.keepWildTab(wildPrompt).catch((error) => notice(error.message));
};
function renderWildTabPrompt(pending) {
  wildCountdownAnimation?.cancel();
  wildPrompt = pending?.id;
  wildTabNotice.hidden = !pending;
  wildTabKeep.hidden = !pending;
  wildTabCountdown.hidden = !pending;
  wildTabReaction.hidden = true;
  wildTabReaction.textContent = '';
  if (pending) {
    wildTabMessage.textContent = ui.text('I’m about to close {service}.', {
      service: pending.service,
    });
    wildCountdownAnimation = wildTabCountdown.animate(
      [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
      { duration: pending.graceMs, fill: 'forwards' },
    );
    requestAnimationFrame(() => {
      if (wildPrompt === pending.id && wildTabKeep.checkVisibility({ visibilityProperty: true }))
        void api.wildTabPromptShown(pending.id).catch(() => {});
    });
  }
  scheduleRegions();
}
function renderInstalledVersion(status) {
  const version = status?.current;
  if (typeof version !== 'string') return;
  document.getElementById('capri-header-version').textContent = version
    .replace(/^v/u, '')
    .replace(/^(\d+\.\d+\.\d+)-experimental\.(\d+)$/u, '$1E$2');
  const label = document.getElementById('capri-version');
  label.textContent = version;
  label.hidden = false;
}
function renderMicrophoneLabel(value) {
  const label =
    value.status === 'listening'
      ? value.wakeState === 'waiting'
        ? 'Say {name}'
        : value.recognitionPhase === 'processing'
          ? 'TRANSCRIBING'
          : 'LISTENING'
      : value.enabled
        ? 'STARTING'
        : 'TRANSCRIPT';
  const language = (value.language ?? 'en').toUpperCase();
  const caption = signalLabel(label, value);
  microphoneLabelTicker.set(caption);
  microphoneTextTicker.set(microphoneText || language);
  document.getElementById('microphone-preview').title =
    language + ' // ' + caption + (microphoneText ? '\n' + microphoneText : '');
}
function refreshInterface() {
  renderHolidayMode();
  voiceVolumeMenu.render();
  clippingMenu.render();
  thinkingMode.refresh();
  internetMode.refresh();
  renderInferenceLabel(inference, ui);
  if (!inferencePicker.menu.hidden && inferencePicker.value) inferencePicker.render();
  if (companionLocale !== ui.language) guide.refresh();
  if (companionLocale !== ui.language) {
    companionLocale = ui.language;
    scheduleRegions();
    setAvatarExpression(avatarExpression);
    packetOriginLabel.textContent = ui.text(packetOrigin);
    if (packetPrompt) setPacketInput('', packetPrompt);
    subtitleController.render();
    if (computerTaskLabel)
      document.getElementById('computer-task-live').textContent = ui.text(computerTaskLabel);
    if (dueReminder && !dueReminder.title)
      document.getElementById('time-alert-text').textContent = ui.text('Timer finished.');
    timeHUD.draw();
    attachmentComposer?.render();
    publishDesktopStatus();
  }
  showVoiceSettings(voiceSettings);
  speechPanel.renderValue();
  refreshDimmingLabels();
  voiceEffectsPanel.refreshLocale();
  if (noticeSource)
    notice(noticeSource, elements.notice.dataset.severity, { repairCharacter: noticeCharacterRepair });
  renderCharacterGraphicsWarning();
  if (microphoneClient?.state) renderMicrophoneLabel(microphoneClient.state);
  if (initiativePanel.currentStatus) initiativePanel.status(initiativePanel.currentStatus);
  screenPanel?.refreshLocale();
  memoryHUD.refreshLocale();
  for (const id of messageViews.keys()) renderHistoryMessage(messages.get(id), true);
  controls();
  updateAvatarDetachButton();
  scheduleRegions();
}

function controls() {
  inferencePicker.syncBusy();
  thinkingMode.setReady(ready);
  syncSleepingVisual();
  presence.phase = backend.phase;
  const preparingModels =
    !startupPanel.value?.finished &&
    startupPanel.value?.stages.some(({ id, state }) => id === 'models' && state === 'running');
  const modelLoading = warmingModels || preparingModels || modelMemory === 'loading';
  presence.modelState = modelLoading ? 'loading' : modelMemory;
  presence.typing =
    document.activeElement === elements.message && Boolean(elements.message.value.trim());
  const busy =
    characterSwitchLocked ||
    submitting ||
    callSpeechPending ||
    Boolean(activeTurnId) ||
    languagePanel.installation?.phase === 'installing';
  updateHistoryClear();
  internetMode.setReady(ready);
  internetMode.setBusy(busy || Boolean(attachmentComposer?.pending));
  const draft = elements.message.value.trim();
  const localExecutable = executableDraftIsLocal(draft, {
    platform: languagePanel.platform,
    coding: codingEnabled,
  });
  screenPanel?.availability(ready && backend.phase === 'ready', busy);
  const localClip = localVideoDraft(draft);
  elements.send.hidden = Boolean(activeTurnId) && !localClip;
  elements.stop.hidden = !activeTurnId && !voiceBusy && !callSpeechPending;
  elements.send.disabled =
    !ready ||
    needsCharacter ||
    (busy && !(localClip && !submitting && !characterSwitchLocked)) ||
    Boolean(attachmentComposer?.pending) ||
    (!localClip && backend.phase !== 'ready' &&
      power.phase === 'awake' &&
      !isClipCommand(draft) &&
      !isSleepCommand(draft) &&
      !explicitOwnerMemory(draft, languagePanel.characterId) &&
      !localExecutable &&
      !(!codingEnabled && skillState['capri.timers']?.enabled && standaloneTimeRequest(draft))) ||
    (!draft && !attachmentComposer?.items.length) ||
    draft.length > 8000;
  if (attachmentComposer) {
    attachmentComposer.button.disabled =
      busy || attachmentComposer.pending || !ready || backend.phase !== 'ready';
    if (attachmentComposer.items.length && backend.phase !== 'ready') elements.send.disabled = true;
  }
  const downloadingModels = backend.phase === 'downloading-models';
  elements.reconnect.hidden =
    (!needsCharacter && !downloadingModels && backend.phase !== 'offline') || busy;
  const hideModelButton =
    !ready || backend.phase !== 'ready' || modelLoading || modelMemory === 'ready';
  if (warmModelsButton.hidden !== hideModelButton) {
    warmModelsButton.hidden = hideModelButton;
    scheduleRegions();
  }
  warmModelsButton.disabled = hideModelButton || busy;
  const modelButtonLabel = ui.text('Load models');
  const modelButtonText = warmModelsButton.querySelector('span');
  if (modelButtonText.textContent !== modelButtonLabel)
    modelButtonText.textContent = modelButtonLabel;
  elements.status.classList.toggle('sr-only', elements.reconnect.hidden);
  if (!elements.reconnect.hidden) {
    const label = ui.text(
      needsCharacter
        ? 'Choose a character'
        : downloadingModels
          ? 'Pause download'
          : backend.code === 'CAPRI_LOCAL_MODEL_SETUP_REQUIRED'
            ? 'Language model'
            : backend.code === 'CAPRI_INFERENCE_API_SETUP_REQUIRED'
              ? 'API connections'
              : 'Reconnect',
    );
    if (elements.reconnect.textContent !== label) elements.reconnect.textContent = label;
  }
  const status = ui.text(
    needsCharacter ? 'Choose a character' : activeTurnId
      ? (pendingMusicTools.values().next().value ?? 'Capri is replying…')
      : voiceBusy
        ? 'Capri is speaking…'
        : backend.message,
  );
  if (elements.status.textContent !== status) elements.status.textContent = status;
  document.body.dataset.phase = backend.phase;
  document.body.dataset.replying = String(Boolean(activeTurnId));
  document.body.dataset.voiceBusy = String(voiceBusy);
  voiceEffectsPanel.availability(!voiceBusy && !activeTurnId && voiceSettings.language !== 'off');
  const mic = microphoneClient?.state;
  const callOutput = voicePlayer.callOutputState().available;
  const systemIndicator = document.getElementById('system-audio-indicator');
  const callSpeechDisabled =
    !ready ||
    backend.phase !== 'ready' ||
    power.phase !== 'awake' ||
    busy ||
    voiceBusy ||
    callSpeechPending ||
    !voiceSettings.enabled ||
    voiceSettings.error ||
    voiceSettings.language === 'off';
  systemIndicator.hidden = !mic?.systemAudioActive;
  document.getElementById('call-microphone-indicator').hidden =
    !voicePlayer.callOutputState().mixingMic;
  document.getElementById('call-audio-dock').hidden = !callOutput && systemIndicator.hidden;
  document.getElementById('call-speak').hidden = !callOutput;
  document.getElementById('call-speak-last').hidden = !callOutput;
  document.getElementById('call-ask').hidden = !callOutput || !allowModelCallAudio;
  document.getElementById('call-output-stop').hidden = !callOutput;
  document.getElementById('call-speak').disabled = callSpeechDisabled || !draft;
  document.getElementById('call-speak-last').disabled =
    !callOutput || callSpeechDisabled || !lastCallReply();
  document.getElementById('call-ask').disabled =
    callSpeechDisabled ||
    !draft ||
    draft.length > 1200 ||
    Boolean(attachmentComposer?.items.length || attachmentComposer?.pending);
  const micButton = document.getElementById('microphone-toggle');
  const micState = microphoneButtonState(mic, { ready, backendPhase: backend.phase });
  const micEnabled = micState.enabled;
  micButton.disabled = micState.headerDisabled;
  setMicrophoneButtonBusy(micButton, micState.loading);
  micButton.setAttribute('aria-pressed', String(micEnabled));
  const micLabel = micState.loading
    ? `${ui.text('Preparing speech recognition…')} — ${ui.text('Cancel')}`
    : ui.text(
        micEnabled
          ? 'Disable microphone'
          : 'Enable microphone (' + languageName(mic?.language ?? 'en') + ')',
      );
  micButton.setAttribute('aria-label', micLabel);
  micButton.title = !mic?.available
    ? ui.text(
        languagePanel.platform === 'win32'
          ? 'Install the selected recognition pack first.'
          : NATIVE_RECOGNITION_SETUP,
      )
    : micLabel + ' — ' + (mic.actualDeviceLabel || mic.deviceLabel || ui.text('System default'));
  publishAvatarComposer();
  scheduleRegions();
}

function publishAvatarComposer(force = false) {
  if (!ready || !attachmentComposer || !api.publishAvatarComposer) return;
  const loading = headerMic.getAttribute('aria-busy') === 'true';
  const listening = document.body.dataset.commandListening === 'true';
  const value = {
    draft: elements.message.value,
    draftRevision: miniDraftRevision,
    canSend: !elements.send.disabled,
    canAttach:
      skillState['capri.attachment-viewer']?.enabled === true &&
      !attachmentComposer.button.disabled,
    showAttach: showComposerSkill(skillState, 'capri.attachment-viewer'),
    busy: Boolean(
      submitting ||
        activeTurnId ||
        attachmentComposer.pending ||
        callSpeechPending ||
        languagePanel.installation?.phase === 'installing',
    ),
    attachments: attachmentComposer.items.map(({ id, name }) => ({ id, name })),
    thinking: {
      ...thinkingMode.snapshot(),
      visible: showComposerSkill(skillState, 'capri.reasoning'),
    },
    internet: {
      ...internetMode.snapshot(),
      visible: showComposerSkill(skillState, 'capri.web-search'),
    },
    microphone: {
      loading,
      listening,
      disabled: skillState['capri.microphone']?.enabled !== true || headerMic.disabled || loading,
      label: ui.text(
        loading ? 'Preparing speech recognition…' : listening ? 'Stop voice input' : 'Speak now',
      ),
    },
    labels: {
      message: characterLabel('Message {character}'),
      placeholder: elements.message.placeholder,
      attach: ui.text('Attach files'),
      attachments: ui.text('Attachments'),
      microphone: ui.text('Speak now'),
      keyboard: characterLabel('Message {character}'),
      menu: ui.text('Show Capri'),
      send: ui.text('Send message'),
      sendHint: ui.text('Send (Enter)'),
      remove: ui.text('Remove'),
      working: ui.text('Capri is replying…'),
      microphoneLoading: ui.text('Preparing speech recognition…'),
      actionFailed: ui.text('Your message could not be sent. Reconnect or try again.'),
    },
    locale: ui.language,
    status:
      internetMode.statusText || thinkingMode.prefaceText || attachmentComposer.info.textContent,
    error: elements.notice.hidden ? '' : document.getElementById('notice-message').textContent,
    theme: interfaceThemeColors(companionSettings?.interfaceTheme),
  };
  const encoded = JSON.stringify(value);
  if (!force && encoded === lastMiniSnapshot) return;
  lastMiniSnapshot = encoded;
  api.publishAvatarComposer(value).catch(() => {
    lastMiniSnapshot = undefined;
  });
}

async function avatarComposerAction(event) {
  const action = event.action;
  let accepted = false;
  try {
    if (
      action.type === 'edit' && !characterSwitchLocked &&
      (action.revision > miniDraftRevision ||
        (action.revision === miniDraftRevision && action.draft === elements.message.value))
    ) {
      miniDraftRevision = action.revision;
      elements.message.value = action.draft;
      presence.touch();
      sizeInput();
      controls();
      accepted = true;
    } else if (action.type === 'submit' && !elements.send.disabled) {
      void send();
      accepted = true;
    } else if (action.type === 'thinking') {
      accepted = await thinkingMode.setEnabled(action.enabled);
    } else if (action.type === 'internet') {
      accepted = await internetMode.setEnabled(action.enabled);
    } else if (
      action.type === 'microphone' &&
      !headerMic.disabled &&
      headerMic.getAttribute('aria-busy') !== 'true'
    ) {
      void inputMic.onclick();
      accepted = true;
    } else if (action.type === 'files' && !attachmentComposer.button.disabled) {
      const files = action.files.map(({ name, bytes }) => new File([bytes], name));
      if (action.overflow) files.push(new File([], ''));
      void attachmentComposer.add(files);
      accepted = true;
    } else if (action.type === 'remove') {
      accepted = attachmentComposer.remove(action.id);
    } else if (action.type === 'attachment-error') {
      attachmentComposer.messages = ['Capri could not read this file or its media codec.'];
      attachmentComposer.render();
      accepted = true;
    }
    publishAvatarComposer(action.type === 'edit' && !accepted);
  } finally {
    await api.acknowledgeAvatarComposer({ id: event.id, accepted }).catch(() => {});
  }
}

function scrollToLatest() {
  if (followOutput) elements.messages.scrollTop = elements.messages.scrollHeight;
}

function updateHistoryClear() {
  elements['history-clear'].disabled =
    !ready ||
    backend.phase !== 'ready' ||
    submitting ||
    Boolean(activeTurnId) ||
    clearingHistory ||
    messages.size === 0;
}

function labelCopyButton(button) {
  const label = ui.text(button.hasAttribute('data-copied') ? 'Message copied' : 'Copy message');
  button.title = label;
  button.setAttribute('aria-label', label);
}

function putMessage(message) {
  if (!messages.has(message.id)) latestMessageId = message.id;
  messages.set(message.id, message);
  if (message.role === 'assistant' && message.turnId === activeTurnId)
    activeAssistantId = message.id;
  if (!elements['history-panel'].hidden) {
    renderHistoryMessage(message);
    scrollToLatest();
  }
  elements['history-empty'].hidden = messages.size > 0;
  updateHistoryClear();
}

function renderHistoryMessage(message, refreshLocale = false) {
  let view = messageViews.get(message.id);
  if (!view) {
    const node = document.createElement('article');
    node.className = 'message';
    node.dataset.role = message.role;
    const label = document.createElement('div');
    label.className = 'message-label';
    const heading = document.createElement('div');
    heading.className = 'message-heading';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'message-copy';
    copy.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5h8v9H5zM3 11H2V2h8v1"/><path d="m3 8 3 3 7-7"/></svg>`;
    let resetCopy;
    const { id } = message;
    copy.onclick = async () => {
      try {
        if (!(await api.copyMessage(id))) throw new Error();
        copy.dataset.copied = '';
        labelCopyButton(copy);
        elements.announcement.textContent = ui.text('Message copied');
        clearTimeout(resetCopy);
        resetCopy = setTimeout(() => {
          delete copy.dataset.copied;
          labelCopyButton(copy);
        }, 1500);
      } catch {
        notice('Could not copy the message.', 'warning');
      }
    };
    heading.append(label, copy);
    const text = document.createElement('p');
    text.className = 'message-text';
    text.dir = 'auto';
    const attachments = document.createElement('ul');
    attachments.className = 'message-attachments';
    attachments.hidden = true;
    const status = document.createElement('div');
    status.className = 'message-status';
    const sources = document.createElement('section');
    sources.className = 'message-web-sources';
    sources.hidden = true;
    node.append(heading, attachments, text, sources, status);
    elements.messages.append(node);
    view = { node, label, text, attachments, sources, status, copy };
    messageViews.set(message.id, view);
    refreshLocale = true;
  }
  if (refreshLocale) {
    view.label.textContent = message.role === 'user' ? ui.text('You') : (message.characterName === 'Билл Шифр' ? billName(ui.language) : message.characterName ?? characterName);
    labelCopyButton(view.copy);
  }
  if (view.text.textContent !== message.text) view.text.textContent = message.text;
  view.copy.disabled = !message.text.trim() || message.status === 'streaming';
  historyAttachments.render(view.attachments, message.attachments);
  internetMode.renderSources(view.sources, message.role === 'assistant' ? message.webSources : [], {
    turnId: message.turnId,
  });
  view.node.dataset.status = message.status;
  view.status.textContent = ui.text(
    message.status === 'interrupted'
      ? 'Stopped'
      : message.status === 'error'
        ? 'Response incomplete'
        : '',
  );
}

let interfaceLanguageRevision = 0;
const clipIndicator = document.getElementById('clipping-indicator');
const videoResult = document.getElementById('video-result');
const clippingMenu = new ClippingMenu({
  button: clipIndicator,
  api,
  ui,
  onLayout: scheduleRegions,
});
document.getElementById('video-settings').onclick = () =>
  api.openSettings('clipping').catch((error) => notice(error.message));
document.getElementById('video-dismiss').onclick = () => {
  videoResult.hidden = true;
  sizeInput();
  scheduleRegions();
};
function showClipping(state) {
  clippingMenu.show(state);
  scheduleRegions();
}
function onEvent(event) {
  if (typeof event.billPowerAllowed === 'boolean') billPowerAllowed = event.billPowerAllowed;
  if (event.type === 'letter.preview') {
    presence.reveal();
    newYearLetter.preview(event.recipient);
    return;
  }
  if (event.type === 'settings.interface-volume-preview') {
    interfaceSounds.setVolume(event.volume ?? readInterfaceSoundVolume());
    return;
  }
  if (event.type === 'clipping.status') return showClipping(event.state);
  if (event.type === 'clipping.result') {
    videoResult.querySelector('span').textContent = clippingMessage(event, ui);
    videoResult.hidden = false;
    sizeInput();
    scheduleRegions();
    return;
  }
  if (event.type === 'companion.visibility') {
    holidayDecor.setNativeVisible(event.visible === true);
    return;
  }
  if (event.type === 'character.activation') {
    void activateCharacterScene(event.epoch, event.attempt).catch((error) =>
      console.warn('Could not apply character scene:', error?.message));
    return;
  }
  if (event.characterEpoch !== undefined && characterEpoch !== undefined && event.characterEpoch !== characterEpoch)
    return;
  if (event.type === 'character.switch-lock') {
    characterSwitchLocked = event.active === true;
    elements.message.readOnly = characterSwitchLocked;
    controls();
    return;
  }
  if (event.type === 'character.stop-playback') {
    voicePlayer.stop();
    void api.playbackState(false).catch(() => {});
    return;
  }
  if (event.type === 'character.resume-microphone') {
    resumeMicrophoneAfterRestart = true;
    resumeRestartedMicrophone();
    return;
  }
  if (changingCharacter && (
    event.type.startsWith('turn.') ||
    event.type.startsWith('voice.') ||
    ['avatar.selection', 'avatar.wave', 'avatar.headpat', 'avatar.observation',
      'conversation.cleared', 'companion.settings'].includes(event.type)
  )) return;
  if (event.type === 'window.portrait-fallback') {
    signalFx?.crt.disableForSession();
    return;
  }
  if (event.type === 'skills.settings') {
    skillState = event.settings;
    if (!skillState['capri.music']?.enabled && musicClient.run) musicClient.stop(false);
    if (event.changed === 'capri.attachment-viewer' && !skillState[event.changed]?.enabled)
      attachmentComposer.clear();
    skillButtons.render(event.settings);
    renderVoiceButton();
    renderVoiceSetupWarning();
    voiceVolumeMenu.position();
    clippingMenu.position();
    if (event.changed === 'capri.timers') controls();
    else publishAvatarComposer();
    return;
  }
  if (event.type === 'coding.settings') {
    showCodingMode(event);
    controls();
    return;
  }
  if (event.type === 'application.access') {
    showApplicationAccess(event.settings);
    return;
  }
  if (event.type === 'avatar.reply-hover') {
    replyVisibility.hold('detached', event.hovered === true);
    return;
  }
  if (event.type === 'thinking.settings') {
    thinkingMode.configure(event.settings);
    return;
  }
  if (event.type === 'internet.settings') {
    internetMode.configure(event.settings);
    return;
  }
  if (event.type === 'music.status') {
    const wasReady = musicAnimationReady(musicState);
    musicState = { ...musicState, ...event };
    musicClient.setState(event);
    renderMusicState();
    if (!wasReady && musicAnimationReady(musicState) && ready)
      animateCharacter(
        performance.now(),
        presence.snapshot(),
        matchMedia('(prefers-reduced-motion: reduce)').matches,
      );
    return;
  }
  if (event.type === 'music.stop-requested') {
    if (musicClient.run) musicClient.stop(false);
    return;
  }
  if (event.type === 'avatar.composer.action') {
    void avatarComposerAction(event);
    return;
  }
  if (event.type === 'startup-intro.skip') {
    startupIntro?.cancel(false);
    return;
  }
  if (event.type === 'avatar.headpat') {
    lastSpriteTap = null;
    if (tapReaction.active || avatarTapsSleeping(power.phase, backend.phase)) return;
    if (avatarDetachPhase === 'attached' && characterMesh?.model && !characterMesh.canvas.hidden) {
      lastSpriteTap = event.point;
      showAvatarTap(1, 'affectionate');
      return;
    }
    if (avatarDetachPhase === 'attached')
      headpat.play(
        elements.sprite,
        event.point,
        avatarViewport(),
        renderedFrame?.kind !== 'reviewed_music',
        renderedFrame?.id,
      );
    return;
  }
  if (event.type === 'avatar.tap') {
    if (billArt(elements.sprite.src) && !presence.sleeping) {
      billTouchReaction = event.level === undefined ? billVisuals?.billTouch(event.tone, performance.now()) : null;
      signalFx?.invalidate();
    }
    if (tapReaction.set(event.level)) {
      headpat.clear();
      if (event.level === 3) {
        lastSpriteTap = null;
        portraitWave.stop();
      }
    }
    if (tapReaction.level === 3 || avatarTapsSleeping(power.phase, backend.phase)) return;
    if (characterMesh?.model && !characterMesh.canvas.hidden) {
      if (event.pulse) showAvatarTap(event.count, event.tone);
      return;
    }
    if (renderedFrame?.kind === 'reviewed_music') {
      if (avatarDetachPhase === 'attached' && event.part !== 'head' && lastSpriteTap) {
        headpat.play(elements.sprite, lastSpriteTap, avatarViewport(), false, renderedFrame.id);
        lastSpriteTap = null;
      }
      return;
    }
    if (event.pulse) showAvatarTap(event.count, event.tone);
    if (event.part !== 'head' && avatarDetachPhase === 'attached' && !headpat.hearts && !tapReaction.active)
      headpat.react(elements.sprite, renderedFrame?.id, event.tone);
    return;
  }
  if (event.type === 'avatar.detach') {
    replyVisibility.hold('detached', false);
    updateAvatarDetachPhase(event.phase);
    const preset =
      companionSettings?.detachedStyle === 'dialogue' ? 'off' : companionSettings?.teleportSound;
    if (
      preset &&
      preset !== 'off' &&
      ['leaving', 'teleporting', 'returning'].includes(event.phase)
    ) {
      void cueAudioContext()
        .then((context) => {
          if (!context) return;
          const startAt = event.teleportTiming?.startAt;
          if (Number.isFinite(startAt)) {
            const buildDelay = matchMedia('(prefers-reduced-motion: reduce)').matches
              ? 0 : teleportTravelTime(companionSettings) * johnnyAssemblyStart;
            const delay = startAt + buildDelay - Date.now();
            playCharacterTeleport(context, languagePanel.characterId, preset, Math.max(0, delay) / 1000);
          } else playCharacterTeleport(context, languagePanel.characterId, preset);
        })
        .catch(() => {});
    }
    return;
  }
  if (event.type === 'wake.error') {
    notice(event.message);
    return;
  }
  if (event.type === 'voice.warning') {
    if (event.turnId) replyVisibility.protect(event.turnId);
    notice(event.message, 'warning');
    return;
  }
  if (event.type === 'wake.audio-ready') {
    wakeFeedback.configure(companionSettings, () => api.wakeAudio());
    return;
  }
  if (event.type === 'time.hud-selected') {
    timeHUD.select(event.id);
    return;
  }
  if (event.type === 'initiative.activity') {
    initiativePanel.activity(event.settings);
    return;
  }
  if (event.type === 'settings.toggle-portrait') {
    togglePresence();
    return;
  }
  if (event.type === 'settings.set-portrait') {
    const expanded = presence.snapshot().expanded;
    presence.setPinned(event.active);
    if (event.preservePresentation === true && expanded) presence.reveal();
    scheduleRegions();
    return;
  }
  if (event.type === 'reminder.wake') {
    presence.wakeUp();
    presence.reveal();
    redrawAvatar();
    return;
  }
  if (event.type === 'reminder.delivery' && event.state === 'failed') {
    notice(event.error || 'Reminder voice unavailable.');
    return;
  }
  if (event.type === 'glitch.preview') {
    if (event.billVariant) {
      // The host sends the same variant directly to a detached avatar.
      if (billArt(elements.sprite.src) && billVisuals && avatarDetachPhase === 'attached' &&
          !presence.sleeping && event.settings.glitchEnabled &&
          billVisuals.billMotionAllowed(matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        activeBillBurst = billVisuals.billPreviewBurst(event.billVariant, performance.now(),
          event.settings.glitchStrength / 100, renderedFrame?.id ?? 'neutral', event.billOrder);
        signalFx.invalidate();
      }
    } else signalFx.preview(event.settings);
    return;
  }
  if (event.type === 'open-time') {
    void timePanel.open(true);
    return;
  }
  if (event.type === 'time.changed') {
    timeHUD.show(event.objects);
    if (!timePanel.panel.hidden) timePanel.show(event.objects);
    return;
  }
  if (event.type === 'time.due') {
    presence.reveal();
    dueReminder = event.object;
    document.getElementById('time-alert-text').textContent =
      event.object.title || ui.text('Timer finished.');
    document.getElementById('time-alert').hidden = false;
    scheduleRegions();
    return;
  }
  if (event.type === 'action.approval') {
    pendingAction = event.proposal;
    clearTimeout(pendingActionTimer);
    document.getElementById('action-approval').hidden = !pendingAction;
    if (pendingAction) {
      presence.reveal();
      document.getElementById('action-approval-title').textContent = ui.text(pendingAction.title);
      document.getElementById('action-approval-detail').textContent = pendingAction.detail;
      pendingActionTimer = setTimeout(
        () => {
          const request = pendingAction;
          pendingAction = null;
          document.getElementById('action-approval').hidden = true;
          if (request) api.actionRespond({ id: request.id, accepted: false }).catch(() => {});
          scheduleRegions();
        },
        Math.max(0, pendingAction.expiresAt - Date.now()),
      );
    }
    scheduleRegions();
    return;
  }
  if (event.type === 'spotify.settings') {
    applicationsPanel.showSpotify(event.settings);
    return;
  }
  if (event.type === 'models.status') {
    modelsPanel.show(event);
    scheduleRegions();
    return;
  }
  if (event.type === 'models.memory') {
    modelMemory = event.state;
    controls();
    return;
  }
  if (event.type === 'open-models') {
    modelsPanel.open(true).catch((error) => notice(error.message));
    return;
  }
  if (event.type === 'updates.status') {
    renderInstalledVersion(event);
    updatesPanel.show(event);
    updateNotification.show(event);
    scheduleRegions();
    return;
  }
  if (event.type === 'open-updates') {
    updatesPanel.open(true).catch((error) => notice(error.message));
    return;
  }
  if (event.type === 'confirmation.request') {
    void confirmationRequests.request(event).catch((error) => notice(error.message));
    return;
  }
  if (event.type === 'confirmation.closed') {
    confirmationRequests.close(event.id);
    return;
  }
  if (event.type === 'startup.progress') {
    startupPanel.update(event);
    controls();
    scheduleRegions();
    return;
  }
  if (event.type === 'companion.settings') {
    configureCompanionScene(event.settings);
    if (event.reset === true) {
      // A preference reset is not a new reply: keep the current answer readable.
      // The next turn clears the manual reveal and follows the restored defaults.
      replyVisibility.reveal();
      subtitleController.render();
    }
    scheduleRegions();
    return;
  }
  if (event.type === 'monitor.error') {
    notice(event.message);
    return;
  }
  if (event.type === 'chess.explain') {
    const draft = elements.message.value.trimEnd();
    elements.message.value = draft ? `${draft}\n\n${event.draft}` : event.draft;
    elements.message.dispatchEvent(new Event('input', { bubbles: true }));
    elements.message.focus();
    return;
  }
  if (event.type === 'settings.renderer-lost') {
    notice('Settings closed unexpectedly. Open Settings to try again.');
    return;
  }
  if (event.type === 'open-companion') {
    companionPanel.open(true);
    return;
  }
  if (event.type === 'conversation.cleared') {
    clearConversationView();
    return;
  }
  if (event.type === 'microphone.gain') voicePlayer.setMicrophoneGain(event.microphoneGain);
  if (microphoneClient.event(event)) return;
  if (event.type === 'audio-routing.changed') {
    applyAudioRouting(event);
    return;
  }
  if (event.type === 'voice.settings') {
    showVoiceSettings(event);
    controls();
    return;
  }
  if (event.type === 'open-voice-effects') {
    voiceEffectsPanel.open(true);
    return;
  }
  if (event.type === 'open-languages') {
    languagePanel.open(true);
    return;
  }
  if (event.type === 'open-speech-settings') {
    speechPanel.open(true);
    return;
  }
  if (event.type === 'speech.settings') {
    speechPanel.show(event.settings);
    microphoneClient.settings({ microphoneGain: event.settings.microphoneGain });
    voicePlayer.setMicrophoneGain(event.settings.microphoneGain);
    return;
  }
  if (event.type === 'open-file-access') {
    fileAccessPanel.open(true);
    return;
  }
  if (event.type === 'file-access') {
    fileAccessPanel.show(event.settings);
    ui.apply(ui.language);
    return;
  }
  if (event.type === 'computer-access' && event.fileAccess) {
    fileAccessPanel.show(event.fileAccess);
  }
  if (event.type === 'open-applications') {
    applicationsPanel.open(true);
    return;
  }
  if (event.type === 'applications') {
    applicationsPanel.show(event.settings);
    return;
  }
  if (event.type === 'open-initiative') {
    initiativePanel.open(true);
    return;
  }
  if (event.type === 'initiative.settings') {
    initiativePanel.show(event.settings);
    return;
  }
  if (event.type === 'initiative.status') {
    initiativePanel.status(event.settings);
    scheduleRegions();
    return;
  }
  if (event.type === 'initiative.error') {
    notice(event.message);
    return;
  }
  if (event.type === 'open-screen') {
    screenPanel.open(true);
    return;
  }
  if(event.type==='computer.realtime-error'){
    notice(event.message);
    return;
  }
  if (event.type === 'computer.control') {
    const stop = document.getElementById('computer-control-stop');
    stop.hidden = !event.active || event.idleCursor;
    stop.onclick = () => window.capri.stopComputerControl();
    sizeInput();
    scheduleRegions();
    return;
  }
  if (event.type === 'computer.task') {
    const status = document.getElementById('computer-task-live');
    const labels = {
      'call-focus': 'Switch to the meeting tab',
      observing: 'Observing the current window',
      planning: 'Thinking',
      acting: 'Performing the action',
      verifying: 'Checking the result',
      completed: 'Ready',
      stopped: 'Stopped',
    };
    status.hidden = !event.active;
    computerTaskLabel = labels[event.phase] ?? 'Computer control';
    status.textContent = ui.text(computerTaskLabel);
    scheduleRegions();
    return;
  }
  if (event.type === 'screen.status') {
    screenPanel.status(event.settings);
    return;
  }
  if (event.type === 'screen.observation') {
    screenPanel.observation(event.settings);
    return;
  }
  if (event.type === 'avatar.observation') {
    if (!presence.sleeping && avatarDetachPhase === 'attached') {
      if (presence.snapshot().expanded)
        playAvatarObservation(elements['sprite-region'], event.kind, currentAvatarFrameId());
      else playAvatarObservation(document.getElementById('compact-status'), event.kind);
    }
    return;
  }
  if (event.type === 'avatar.wave') {
    if (portraitWave.available()) {
      startupIntro?.cancel();
      headpat.clear();
      presence.reveal();
      signalFx?.invalidate();
      void portraitWave.play();
    }
    return;
  }
  if (event.type === 'wild-tabs.prompt') {
    renderWildTabPrompt(event.pending);
    return;
  }
  if (event.type === 'wild-tabs.reaction') {
    if (wildPrompt !== event.id || wildTabNotice.hidden) return;
    wildTabReaction.textContent = event.text;
    wildTabReaction.hidden = false;
    if (!presence.sleeping) director?.react(event.expression, performance.now(), 2200);
    scheduleRegions();
    return;
  }
  if (event.type === 'screen.clip-request') {
    void screenPanel.clipFrame(event);
    return;
  }
  if (event.type === 'screen.clip-status') {
    screenPanel.clipping = event.active;
    screenPanel.renderIndicator();
    return;
  }
  if (event.type === 'screen.clip-saved') {
    void screenshotSound();
    savedScreenshotId = event.screenshot.id;
    const result = document.getElementById('clip-result');
    result.hidden = false;
    result.title = event.screenshot.name;
    sizeInput();
    scheduleRegions();
    return;
  }
  if (event.type === 'screen.reset') {
    screenPanel.reset();
    return;
  }
  if (event.type === 'languages') {
    const revision = ++interfaceLanguageRevision;
    void prepareInterfaceLocale(event.settings.interface)
      .then(() => {
        if (revision !== interfaceLanguageRevision) return;
        languagePanel.show(event.settings);
        applyCharacterLabels();
        skillButtons.render();
        modelsPanel.setConversationLanguage(event.settings.conversation);
        updateNotification.refresh();
      })
      .catch((error) => {
        if (revision === interfaceLanguageRevision) notice(error.message);
      });
    return;
  }
  if (event.type === 'speech-install.status') {
    languagePanel.installStatus(event);
    controls();
    return;
  }
  if (event.type === 'speech-components') {
    languagePanel.installed(event.recognitionAvailability, event.speechAvailability);
    languagePanel.details();
    return;
  }
  if (event.type === 'screen.settings') screenPanel.settings(event.settings);
  if (event.type === 'voice.effects') {
    if (!voiceEffectsPanel.saveTimer && !voiceEffectsPanel.pending)
      voiceEffectsPanel.show(event.settings);
    return;
  }
  if (event.type === 'voice.preview-started') {
    voicePlayer.begin(event.turnId, { effects: event.effects });
    voiceBusy = true;
    controls();
    return;
  }
  if (event.type === 'call-camera.state') {
    cameraPublisher.setState(event.state);
    return;
  }
  if (event.type === 'call-camera.preview') {
    cameraPublisher.setSourceActive(!event.detached);
    cameraPublisher.setPreview(event.enabled);
    return;
  }
  if (event.type === 'call-audio.reset') {
    callSpeechRequest = null;
    callOutputGeneration++;
    callMicrophone.stop();
    voicePlayer.disableCallOutput();
    void microphoneClient.setSystemAudio(false);
    controls();
    return;
  }
  if (event.type === 'call-audio.policy') {
    allowModelCallAudio = event.allowModel === true;
    voicePlayer.setCallVoiceVolume(event.callVoiceVolume);
    controls();
    return;
  }
  if (event.type === 'voice.call-started') {
    if (event.turnId === callSpeechRequest && voicePlayer.callOutputState().available) {
      callSpeechRequest = null;
      voicePlayer.begin(event.turnId, { call: event.route === 'owner-and-call' });
      if (event.reply) notice(event.reply);
      voiceBusy = true;
      controls();
    }
    return;
  }
  if (event.type === 'voice.audio') {
    if (voicePlayer.turnId === event.turnId && voicePlayer.sequence === event.sequence)
      replyVisibility.playback(event.turnId, true);
    voicePlayer.accept(event);
    return;
  }
  if (event.type === 'voice.generated') {
    replyVisibility.generated(event.turnId);
    voicePlayer.finish(event.turnId);
    return;
  }
  if (event.type === 'voice.cancelled') {
    replyVisibility.protect(event.turnId);
    if (voicePlayer.turnId === event.turnId) voicePlayer.stop();
    return;
  }
  if (event.type === 'voice.error') {
    replyVisibility.protect(event.turnId);
    voicePlayer.stop();
    notice(event.message);
    return;
  }
  if (event.type === 'open-dimming') {
    setDimmingPanel(true);
    return;
  }
  if (event.type === 'dimming') {
    showDimmingSettings(event.settings);
    return;
  }
  if (event.type === 'backend') {
    backend = { phase: event.phase, message: event.message, code: event.code };
    controls();
    resumeRestartedMicrophone();
    return;
  }
  if (event.type === 'power.state') {
    showPower(event);
    return;
  }
  if (event.type === 'focus-input') {
    elements.message.focus();
    return;
  }
  if (event.type === 'avatar.selection') {
    voicePlayer.burst();
    showAvatar(event.selection);
    return;
  }
  if (event.type === 'avatar.display-scale') {
    avatarDisplayScale = event.scale;
    updateAvatarScale();
    return;
  }
  if (event.type === 'window.display-frequency') {
    displayFrequency = event.frequency;
    if (companionSettings) updateInterfaceCadence(companionSettings);
    return;
  }
  if (event.type === 'avatar.layout') {
    endSpriteDrag();
    const target = validateAvatarLayout(event.layout);
    if (event.reset) {
      presence.reveal();
      signalFx?.invalidate();
      setPlacement(target, false);
    } else if (
      placementReady &&
      target.framing === avatarPlacement.framing &&
      target.zoom !== avatarPlacement.zoom
    ) {
      animateAvatarZoom(target);
    } else {
      setPlacement(target, false);
    }
    return;
  }
  if (event.type === 'turn.started') {
    if (!responsePaintStarts.has(event.turnId))
      responsePaintStarts.set(event.turnId, performance.now());
    replyVisibility.update(
      { turnId: event.turnId, text: '', status: 'streaming' },
      Boolean(
        !event.silent &&
          voiceSettings.enabled &&
          !voiceSettings.error &&
          voiceSettings.language !== 'off',
      ),
    );
    thinkingMode.begin(event.turnId);
    internetMode.begin(event.turnId);
    if (event.source === 'attachment') attachmentComposer?.clear();
    pendingMusicTools.clear();
    director?.attend(performance.now(), true);
    frameTicket++;
    wantedFrame = '';
    if (!voiceSettings.error && !event.silent) voicePlayer.beginReply(event.turnId);
    else voicePlayer.stop();
    presence.begin(event.turnId);
    if (characterRig === 'mesh3d') {
      clearTimeout(meshReplyTimer);
      textMovingUntil = 0;
      queueMicrotask(publishDesktopStatus);
    }
    voiceBusy =
      !event.silent &&
      voiceSettings.enabled &&
      !voiceSettings.error &&
      voiceSettings.language !== 'off';
    presence.voiceBusy = voiceBusy;
    setPacketOrigin(event.source);
    if (event.user?.text != null) setPacketInput(event.user.text);
    else
      setPacketInput(
        '',
        ['avatar-click', 'chess-reaction'].includes(event.source) ? '' : 'A thought of her own.',
      );
    activeTurnId = event.turnId;
    activeAssistantId = null;
    followOutput = true;
    notice();
    if (event.user) putMessage(event.user);
    putMessage(event.assistant);
    showSubtitles(event.assistant, true);
    controls();
    return;
  }
  if (event.turnId !== activeTurnId) return;
  if (internetMode.event(event)) {
    if (
      event.type === 'turn.web-search' &&
      event.phase === 'ready' &&
      Array.isArray(event.sources)
    ) {
      const message = messages.get(activeAssistantId);
      if (message) putMessage({ ...message, webSources: event.sources });
    }
    return;
  }
  if (thinkingMode.event(event)) return;
  if (event.type === 'turn.tool') {
    if (
      event.turnId === activeTurnId &&
      ['spotify_control', 'youtube_music_control'].includes(event.tool)
    ) {
      if (event.phase === 'start')
        pendingMusicTools.set(
          event.callId,
          event.tool === 'spotify_control'
            ? 'Working with Spotify…'
            : 'Working with YouTube Music…',
        );
      else pendingMusicTools.delete(event.callId);
      controls();
    }
    return;
  }
  if (event.type === 'turn.delta') {
    if (characterRig === 'mesh3d') {
      textMovingUntil = performance.now() + 1100;
      queueMicrotask(publishDesktopStatus);
    }
    presence.text(event.turnId);
    const current = messages.get(activeAssistantId);
    if (current) {
      const firstVisibleText = !current.text;
      const message = { ...current, text: current.text + event.text };
      putMessage(message);
      showSubtitles(message);
      if (firstVisibleText && document.visibilityState === 'visible') {
        const started = responsePaintStarts.get(event.turnId);
        responsePaintStarts.delete(event.turnId);
        if (started !== undefined)
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              void api
                .responsePainted?.({ id: event.turnId, elapsedMs: performance.now() - started })
                .catch(() => {});
            }),
          );
      }
    }
    return;
  }
  if (['turn.completed', 'turn.failed', 'turn.cancelled'].includes(event.type)) {
    if (characterRig === 'mesh3d') {
      const duration = event.type === 'turn.completed' ? Math.min(6500, 400 + (event.assistant?.text?.length || 0) * 40) : 0;
      textMovingUntil = performance.now() + duration;
      queueMicrotask(publishDesktopStatus);
      clearTimeout(meshReplyTimer);
      meshReplyTimer = setTimeout(publishDesktopStatus, duration + 50);
    }
    pendingMusicTools.clear();
    if (event.type === 'turn.completed' && event.assistant?.text?.trim())
      presence.text(event.turnId);
    presence.finish(event.turnId);
    putMessage(event.assistant);
    showSubtitles(event.assistant);
    activeTurnId = null;
    activeAssistantId = null;
    responsePaintStarts.delete(event.turnId);
    notice(event.warning || (event.type === 'turn.failed' ? event.message : ''));
    elements.announcement.textContent = ui.text(
      event.type === 'turn.completed' ? 'Capri has replied.' : event.message,
    );
    controls();
  }
}

attachmentComposer = new AttachmentComposer({
  api,
  text: (value, variables) => ui.text(value, variables),
  onChange: () => {
    sizeInput();
    controls();
  },
  canAttach: () =>
    skillState['capri.attachment-viewer']?.enabled === true && !attachmentComposer.button.disabled,
  isRemote: () => Boolean(inference?.remote),
  canSee: () => attachmentVision,
});

function localVideoDraft(text) {
  return !attachmentComposer?.items.length &&
    clipIntent(text, characterWakeAddress(languagePanel.characterId, characterName)) === 'video';
}
async function send() {
  if (elements.send.disabled) return;
  const epoch = characterEpoch;
  const text = elements.message.value.trim();
  const attachmentIds = attachmentComposer.items.map(({ id }) => id);
  if (localVideoDraft(text)) {
    elements.message.value = '';
    sizeInput();
    controls();
    try {
      await api.send({ id: crypto.randomUUID(), text });
    } catch {
      notice(clippingMessage({ problem: 'save' }, ui));
    }
    return;
  }
  const thinking = thinkingMode.enabled;
  const internet = internetMode.enabled;
  submitting = true;
  notice();
  controls();
  voicePlayer.stop();
  api.stopVoice().catch(() => {});
  if (voiceSettings.enabled) voicePlayer.unlock().catch(() => {});
  const id = crypto.randomUUID();
  responsePaintStarts.set(id, performance.now());
  if (responsePaintStarts.size > 32)
    responsePaintStarts.delete(responsePaintStarts.keys().next().value);
  elements.message.value = '';
  sizeInput();
  try {
    if (attachmentIds.length) {
      const result = await api.sendAttachments({
        id,
        text: text || 'Describe the attached files.',
        attachmentIds,
        thinking,
        internet,
      });
      if (epoch !== characterEpoch) return;
      if (result?.accepted === false) {
        elements.message.value = text;
        attachmentComposer.clear();
        attachmentComposer.message = result.message;
        attachmentComposer.render();
      }
    } else {
      const result = await api.send({ id, text, thinking, internet });
      if (epoch !== characterEpoch) return;
      if (result?.ok === false) {
        if (!elements.message.value) elements.message.value = text;
        notice(result.message);
      }
    }
  } catch (error) {
    if (epoch === characterEpoch && !activeTurnId) {
      elements.message.value = text;
      notice(
        screenImageWarning(error) ?? 'Your message could not be sent. Reconnect or try again.',
      );
    }
  } finally {
    submitting = false;
    sizeInput();
    controls();
  }
}

const visualRegionSelector = '#handle, #input-dock, #subtitle-stage, .resource-warning';
const resizeGrips = document.querySelector('.window-resize');

function pinResizeInsets({ x, y, width, height }) {
  const right = innerWidth - x - width;
  const bottom = innerHeight - y - height;
  resizeGrips.style.inset = `${y}px ${right}px ${bottom}px ${x}px`;
}

function applyWindowLayout({ windowLayout = 'vertical', horizontalMonitorPosition = 'between' }) {
  const state = document.body.dataset;
  if (
    state.windowLayout === windowLayout &&
    state.horizontalMonitorPosition === horizontalMonitorPosition
  )
    return;
  state.windowLayout = windowLayout;
  state.horizontalMonitorPosition = horizontalMonitorPosition;
  portraitLayoutDirty = true;
  scheduleRegions();
}

let viewportWidth = innerWidth;
let viewportHeight = innerHeight;
let portraitLayoutDirty = false;
let composerLayoutDirty = false;
let previousComposerLimit;

function publishRegions() {
  const { avatarDock, avatarDetach, presence: mode, windowLayout } = document.body.dataset;
  const historyOpen = !elements['history-panel'].hidden;
  const homePortrait =
    mode === 'portrait' &&
    avatarDetach === 'attached' &&
    avatarDock !== 'compact' &&
    !historyOpen;
  const horizontalPortrait = homePortrait && windowLayout === 'horizontal';
  const verticalPortrait = homePortrait && !horizontalPortrait;
  const wasVertical = document.body.hasAttribute('data-vertical-portrait');
  const layoutChanged =
    document.body.hasAttribute('data-horizontal-portrait') !== horizontalPortrait;
  document.body.toggleAttribute('data-horizontal-portrait', horizontalPortrait);
  document.body.toggleAttribute('data-vertical-portrait', verticalPortrait);
  const replyHeight = currentReplyHeight();
  if (replyGrip.getAttribute('aria-valuenow') !== String(replyHeight)) {
    replyGrip.setAttribute('aria-valuenow', replyHeight);
    replyLayout.style.setProperty('--reply-max-space', replyHeight + 'px');
  }
  if (horizontalPortrait) {
    if (inputDock.nextElementSibling !== dockTelemetry) inputDock.after(dockTelemetry);
  } else if (callAudioDock.previousElementSibling !== dockTelemetry) {
    callAudioDock.before(dockTelemetry);
  }
  guide.scheduleLayout();
  const compact = mode === 'core' || avatarDock === 'compact';
  const modal = confirmDialog.dialog.open || guide.active || Boolean(document.querySelector('#bill-preview[open]'));
  const detached = avatarDetach === 'detached';
  const resizable =
    !modal && !newYearLetter.expanded &&
    (Boolean(dragMotion?.edge) || detached || (mode === 'portrait' && !compact));
  document.body.toggleAttribute('data-window-resizable', resizable);
  const replyHidden = document.body.dataset.replyHidden === 'true';
  if (
    (wasVertical && !verticalPortrait && (replySlide || replySlidePending)) ||
    (layoutChanged && replyFade)
  )
    settleReplyPresentation(replyHidden);
  const widthChanged = viewportWidth !== innerWidth;
  const heightChanged = viewportHeight !== innerHeight;
  const resized = widthChanged || heightChanged;
  const composerLimit = composerHeightLimit();
  const composerHeightChanged = composerLimit !== previousComposerLimit;
  previousComposerLimit = composerLimit;
  if (resized) {
    endSpriteDrag();
    viewportWidth = innerWidth;
    viewportHeight = innerHeight;
  }
  if (layoutChanged || composerLayoutDirty || widthChanged || composerHeightChanged) {
    composerLayoutDirty = false;
    sizeInput();
  }
  if (layoutChanged || resized) {
    clippingMenu.position();
    subtitleController.reflow();
  }
  if (verticalPortrait) {
    const sliding = Boolean(replySlide);
    if (fitVerticalReply(replyHidden, !modal && !dragMotion) || sliding) {
      inferencePicker.position();
      voiceVolumeMenu.position();
    }
  }
  if (layoutChanged || resized || portraitLayoutDirty) {
    portraitLayoutDirty = false;
    redrawAvatar();
  }
  replyFrame.toggleAttribute(
    'data-hit-region',
    homePortrait && !replyHidden && replyScroll.scrollHeight > replyScroll.clientHeight + 1,
  );
  holidayDecor.layout(homePortrait && !modal, !replyHidden && !replyFade);
  timeHUD.layout(
    homePortrait && !modal && !newYearLetter.expanded,
    portraitPanel,
    !holidayModeButton.hidden,
  );
  const fitBackdrop = compact || replyHidden || windowLayout === 'horizontal';
  const viewport = { width: innerWidth, height: innerHeight };
  const dockViewports = dockScrollViewports();
  const rectangle = (element) => {
    const rect = element.getBoundingClientRect();
    const clip =
      element.closest('#reply-slot[data-resizing]')?.getBoundingClientRect() ??
      dockViewports.find((viewport) => viewport.element.contains(element))?.bounds;
    const x = Math.max(rect.left, clip?.left ?? rect.left);
    const y = Math.max(rect.top, clip?.top ?? rect.top);
    return {
      x,
      y,
      width: Math.min(rect.right, clip?.right ?? rect.right) - x,
      height: Math.min(rect.bottom, clip?.bottom ?? rect.bottom) - y,
    };
  };
  if (!dragMotion?.edge) {
    const dockGrips = resizable && detached && !historyOpen;
    resizeGrips.toggleAttribute('data-resize-dock', dockGrips);
    if (dockGrips) {
      // The visible dock occupies only part of the transparent desktop window.
      pinResizeInsets(
        shadeBounds(
          [elements.handle, document.getElementById('quick-actions'), inputDock].map(rectangle),
          viewport,
          true,
        ),
      );
    } else resizeGrips.style.inset = '';
  }
  const measured = [
    ...document.querySelectorAll(
      fitBackdrop
        ? `[data-hit-region], ${visualRegionSelector}${compact ? '' : ', #portrait-panel'}`
        : '[data-hit-region]',
    ),
  ]
    .filter((element) => getComputedStyle(element).visibility === 'visible')
    .map((element) => ({
      hit:
        element.hasAttribute('data-hit-region') && !element.closest('#reply-slot[data-resizing]'),
      resizeEdge: element.dataset.resizeEdge,
      rect: rectangle(element),
    }));
  // Only the actual answer text is interactive for deliberate selection/copy.
  // The surrounding transparent subtitle stage still passes desktop clicks through.
  const controls = measured
    .filter(({ hit }) => hit)
    .map(({ rect }) => {
      const x = Math.max(0, rect.x);
      const y = Math.max(0, rect.y);
      return {
        x,
        y,
        width: Math.min(innerWidth, rect.x + rect.width) - x,
        height: Math.min(innerHeight, rect.y + rect.height) - y,
      };
    })
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .filter(
      (rect, index, all) =>
        !all.some(
          (other, at) =>
            at !== index &&
            other.x <= rect.x &&
            other.y <= rect.y &&
            other.x + other.width >= rect.x + rect.width &&
            other.y + other.height >= rect.y + rect.height &&
            (at < index || other.width > rect.width || other.height > rect.height),
        ),
    );
  const shade = document.getElementById('window-shade');
  const origin = shade.parentElement.getBoundingClientRect();
  const backdrop = measured.filter(({ resizeEdge }) => !resizeEdge).map(({ rect }) => rect);
  const bounds = shadeBounds(backdrop, viewport, fitBackdrop, origin.y);
  for (const [name, value] of Object.entries({
    left: bounds.x,
    top: bounds.y,
    width: bounds.width,
    height: bounds.height,
  }))
    shade.style[name] = value + 'px';
  dimmingMask.draw(bounds, origin);
  // Keep the letter inside the visible panel. Its animation must never grow
  // the measured backdrop or make the transparent desktop margin clickable.
  const letterHit = newYearLetter.layout(homePortrait && !modal, {
    ...bounds,
    x: bounds.x + origin.x,
    y: bounds.y + origin.y,
  });
  if (letterHit) controls.push(letterHit);
  let footprint;
  if (modal) controls.push({ x: 0, y: 0, ...viewport });
  else if (compact && !historyOpen) {
    // Clamp native placement around the dock's resting position, without its float animation.
    const resting = shadeBounds(backdrop, viewport, true, origin.y);
    if (resting.width > 0 && resting.height > 0) {
      const x = Math.floor(resting.x);
      // Chromium rounds translated DOM rectangles to its internal subpixel precision.
      const y = Math.floor(resting.y + 0.001);
      footprint = {
        x,
        y,
        width: Math.ceil(resting.x + resting.width) - x,
        height: Math.ceil(resting.y + resting.height - 0.001) - y,
      };
    }
  }
  const sprite = avatarHitRegion(elements['sprite-region'].getBoundingClientRect()) ?? {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    enabled: false,
  };
  const replyInset = verticalPortrait
    ? Math.max(0, Math.round(innerHeight - compactReplyHeight(innerHeight, replyHeight) - replySlot.offsetHeight))
    : undefined;
  if (!dragMotion?.edge)
    api.setRegions({ controls, sprite, footprint, historyOpen, replyInset, santaHatReady: !!santaHat() }).catch(() => {});
}

function scheduleRegions() {
  if (regionsFrame) return;
  regionsFrame = requestAnimationFrame(() => {
    try {
      publishRegions();
    } finally {
      regionsFrame = null;
      if (replySlide || (replyFade && dimmingMask.active)) scheduleRegions();
    }
  });
}

function startDrag(event) {
  if (event.button !== 0 || event.target.closest('button') || spriteDrag || dragPointer !== null)
    return;
  const edge = event.currentTarget.dataset.resizeEdge;
  if (edge) {
    // Keep the grip anchored to the edge pressed by the user, even as the dock
    // reflows or its visible height changes within the transparent viewport.
    pinResizeInsets(resizeGrips.getBoundingClientRect());
    event.currentTarget.setAttribute('data-resize-active', '');
    document.body.setAttribute('data-window-resizing', '');
    event.preventDefault();
  } else if (replySlide) settleReplyPresentation(replyVisibility.hidden === true);
  dragPointer = event.pointerId;
  dragMotion = { edge, grip: edge ? event.currentTarget : undefined, dirty: false };
  event.currentTarget.setPointerCapture(event.pointerId);
  const motion = dragMotion;
  const origin = motion.edge ? { x: event.clientX, y: event.clientY } : undefined;
  api
    .startDrag(motion.edge, origin)
    .then((started) => {
      if (dragMotion === motion && !started) cancelDragFrame();
    })
    .catch(() => {
      if (dragMotion === motion) cancelDragFrame();
    });
}

function queueDragFrame(motion) {
  if (motion.frame || motion.sending || !motion.dirty) return;
  motion.frame = requestAnimationFrame(() => {
    motion.frame = 0;
    motion.dirty = false;
    motion.sending = true;
    api
      .dragFrame()
      .catch(() => {})
      .finally(() => {
        motion.sending = false;
        if (dragMotion === motion) queueDragFrame(motion);
      });
  });
}

function moveDrag(event) {
  if (!dragMotion || event.pointerId !== dragPointer) return;
  dragMotion.dirty = true;
  queueDragFrame(dragMotion);
}

function cancelDragFrame() {
  if (dragMotion?.frame) cancelAnimationFrame(dragMotion.frame);
  if (dragMotion?.grip) {
    dragMotion.grip.removeAttribute('data-resize-active');
    document.body.removeAttribute('data-window-resizing');
    scheduleRegions();
  }
  dragMotion = undefined;
  dragPointer = null;
}

function endDrag(event) {
  if (dragPointer === null || (event.pointerId !== undefined && event.pointerId !== dragPointer))
    return;
  cancelDragFrame();
  api
    .endDrag(event.type === 'pointerup')
    .catch(() => {})
    .finally(scheduleRegions);
}

for (const element of [elements.handle, ...document.querySelectorAll('[data-resize-edge]')]) {
  element.addEventListener('pointerdown', startDrag);
  element.addEventListener('pointermove', moveDrag);
  element.addEventListener('pointerup', endDrag);
  element.addEventListener('pointercancel', endDrag);
  element.addEventListener('lostpointercapture', endDrag);
}
elements.handle.title = ui.text('Drag to move the whole window');
function togglePresence() {
  presence.toggle();
  scheduleRegions();
  api
    .setPresencePinned(presence.pinned)
    .catch(() => notice('Could not save Capri’s presence setting.'));
}
document.getElementById('presence-toggle').addEventListener('click', togglePresence);
document.getElementById('companion').addEventListener('pointerenter', () => {
  presence.interacting = true;
  presence.touch();
});
document.getElementById('companion').addEventListener('pointerleave', () => {
  presence.interacting = false;
  presence.touch();
});
elements.message.addEventListener('focus', () => {
  presence.touch();
  controls();
});
elements.message.addEventListener('blur', controls);
document.addEventListener('pointerdown', () => presence.touch(), { passive: true });
elements['sprite-region'].addEventListener('pointerdown', startSpriteDrag);
elements['sprite-region'].addEventListener('pointermove', moveSprite);
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
  elements['sprite-region'].addEventListener(name, endSpriteDrag);
elements['sprite-region'].addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    const delta = Math.max(-240, Math.min(240, event.deltaY * units));
    changeZoom(Math.exp(-delta * 0.0015), {
      x: event.clientX,
      y: event.clientY,
    });
  },
  { passive: false },
);
window.addEventListener('blur', () => {
  endDrag({});
  endSpriteDrag();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    endDrag({});
    endSpriteDrag();
  } else {
    if (subtitleController.state.id) renderSubtitle();
    guide.maybeStart();
  }
});
window.addEventListener('keydown', (event) => {
  if (document.querySelector('#bill-preview[open]')) return;
  if (event.ctrlKey && event.shiftKey && event.code === 'KeyG' && !event.repeat &&
      !guide.active && !newYearLetter.expanded && billArt(elements.sprite.src)) {
    event.preventDefault();
    previewBillEffects().catch(error => {
      console.warn('Bill preview unavailable', error);
      notice(ui.language?.startsWith('ru') ? 'Не удалось загрузить эффекты Билла' : 'Bill preview unavailable');
    });
    return;
  }
  if (newYearLetter.expanded) return;
  if (event.key === 'Escape' && document.querySelector('select:open')) return;
  if (event.key === 'Escape' && !modelsPanel.panel.hidden && !confirmDialog.dialog.open) {
    event.preventDefault();
    modelsPanel.open(false);
    return;
  }
  if (event.key === 'Escape' && !updatesPanel.panel.hidden && !confirmDialog.dialog.open) {
    event.preventDefault();
    updatesPanel.open(false);
    return;
  }
  if (confirmDialog.dialog.open) return;
  if (event.key === 'Escape' && !companionPanel.panel.hidden) {
    event.preventDefault();
    companionPanel.open(false);
    return;
  }
  if (event.key === 'Escape' && !document.getElementById('dimming-panel').hidden) {
    event.preventDefault();
    setDimmingPanel(false);
    return;
  }
  if (event.key === 'Escape' && !voiceEffectsPanel.panel.hidden) {
    event.preventDefault();
    if (voiceBusy && !activeTurnId) stopReply();
    voiceEffectsPanel.open(false);
    return;
  }
  if (event.key === 'Escape' && !languagePanel.panel.hidden) {
    event.preventDefault();
    languagePanel.open(false);
    return;
  }
  if (event.key === 'Escape' && !fileAccessPanel.panel.hidden) {
    event.preventDefault();
    fileAccessPanel.open(false);
    return;
  }
  if (event.key === 'Escape' && !applicationsPanel.panel.hidden) {
    event.preventDefault();
    applicationsPanel.open(false);
    return;
  }
  if (event.key === 'Escape' && !initiativePanel.panel.hidden) {
    event.preventDefault();
    initiativePanel.open(false);
    return;
  }
  if (event.key === 'Escape' && !screenPanel.panel.hidden) {
    event.preventDefault();
    screenPanel.open(false);
    return;
  }
  if (event.key === 'Escape' && !elements['history-panel'].hidden) {
    event.preventDefault();
    setHistory(false);
    return;
  }
  if (event.key === 'Escape' && (activeTurnId || voiceBusy || callSpeechPending)) {
    event.preventDefault();
    stopReply();
  }
});
elements.send.addEventListener('click', send);
let activityAt = 0;
elements.message.addEventListener('input', () => {
  miniDraftRevision++;
  if (performance.now() - activityAt > 150) {
    activityAt = performance.now();
    api.activity().catch(() => {});
  }
  presence.touch();
  director?.attend(performance.now(), true);
  sizeInput();
  controls();
});
elements.message.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    send();
  }
});
elements.stop.addEventListener('click', stopReply);
voiceButton.addEventListener('click', async () => {
  if (!voiceSettings.enabled || voiceSettings.error) voicePlayer.unlock().catch(() => {});
  await voiceVolumeMenu.flush();
  const enabled = voiceSettings.error ? true : !voiceSettings.enabled;
  if (!enabled) voicePlayer.stop();
  api
    .setVoiceEnabled(enabled)
    .then(showVoiceSettings)
    .catch((error) => notice(error.message || 'Voice settings could not be saved.'));
});
document.getElementById('microphone-toggle').addEventListener('click', () => {
  if (voiceSettings.enabled) voicePlayer.unlock().catch(() => {});
  notice();
  microphoneClient.toggle();
});
document.getElementById('hide').addEventListener('click', () => api.hide().catch(() => {}));
document
  .getElementById('quit')
  .addEventListener('click', () => api.quit().catch((error) => notice(error.message)));

elements.reconnect.addEventListener('click', () => {
  notice();
  if (needsCharacter) {
    void api.openSettings('characters').catch((error) => notice(error.message));
    return;
  }
  api.reconnect().catch(() => notice('Could not reconnect. Check the local core.'));
});
elements['history-toggle'].addEventListener('click', () =>
  setHistory(elements['history-panel'].hidden),
);
elements['history-close'].addEventListener('click', () => setHistory(false));
elements['history-clear'].addEventListener('click', async () => {
  clearingHistory = true;
  updateHistoryClear();
  try {
    if (await api.resetContext()) elements['history-close'].focus();
  } catch (error) {
    notice(error.message, 'warning');
  } finally {
    clearingHistory = false;
    updateHistoryClear();
  }
});
document.getElementById('dimming-close').addEventListener('click', () => setDimmingPanel(false));
document.getElementById('dimming-enabled').addEventListener('change', updateDimming);
document.getElementById('dimming-level').addEventListener('input', updateDimming);
document.getElementById('dimming-softness').addEventListener('input', updateDimming);
elements['subtitle-previous'].addEventListener('click', () => stepSubtitle(-1));
elements['subtitle-next'].addEventListener('click', () => stepSubtitle(1));
replayButton.addEventListener('click', async () => {
  const { id } = subtitleController.state;
  if (!id) return;
  const click = ++replayClick;
  try {
    // Unlock from the click without holding up cancellation of the old audio.
    void voicePlayer.unlock().catch(() => {});
    await api.replayVoice(id);
  } catch (error) {
    if (replayClick === click)
      notice(
        error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''),
        'warning',
      );
  }
});
document.getElementById('subtitle-collapse').addEventListener('click', () => {
  replyVisibility.hide();
  document.getElementById('subtitle-reveal').focus({ preventScroll: true });
});
document.getElementById('subtitle-reveal').addEventListener('click', () => {
  focusReplyAfterReveal = true;
  replyVisibility.reveal();
});
elements.messages.addEventListener('scroll', () => {
  followOutput =
    elements.messages.scrollHeight - elements.messages.clientHeight - elements.messages.scrollTop <
    45;
});
const portraitPanel = document.getElementById('portrait-panel');
const regionObserver = new ResizeObserver((entries) => {
  if (entries.some(({ target }) => target === portraitPanel || target === inputDock))
    portraitLayoutDirty = true;
  if (portraitLayoutDirty) signalFx?.invalidate();
  scheduleRegions();
});
let composerWidth;
new ResizeObserver(([{ contentRect }]) => {
  if (contentRect.width === composerWidth) return;
  composerWidth = contentRect.width;
  composerLayoutDirty = true;
  scheduleRegions();
}).observe(elements.message.parentElement);
for (const element of document.querySelectorAll(
  `[data-hit-region], ${visualRegionSelector}, #portrait-panel, #input-dock`,
))
  if (element !== elements['sprite-region']) regionObserver.observe(element);
for (const scroller of document.querySelectorAll(
  '.dock-notifications, .dock-telemetry, #process-graphs-hud, #memory-hud',
))
  scroller.addEventListener('scroll', scheduleRegions, { passive: true });
document.getElementById('clip-open').addEventListener('click', () => {
  if (savedScreenshotId)
    api
      .openScreenshot(savedScreenshotId)
      .catch(() => notice('The screenshot could not be opened.'));
});
document
  .getElementById('clip-folder')
  .addEventListener('click', () =>
    api.openScreenshotsFolder().catch(() => notice('The screenshot folder could not be opened.')),
  );
document.getElementById('clip-close').addEventListener('click', () => {
  document.getElementById('clip-result').hidden = true;
  sizeInput();
  scheduleRegions();
});
window.addEventListener('resize', scheduleRegions);
document.fonts.ready.then(() => {
  if (subtitleController.state.id) showSubtitles(subtitleController.state);
  scheduleRegions();
});
const skillButtons = skillToolbar({
  ui,
  openSettings: (section) => api.openSettings(section).catch((error) => notice(error.message)),
  onLayout: scheduleRegions,
  inputMic,
});
document.getElementById('microphone-toggle').before(clipIndicator);
const unsubscribe = api.onEvent(onEvent);
startupIntro = new StartupIntro({
  getArtKey: () => avatarPalette,
  canvas: document.getElementById('startup-intro'),
  api,
  eligible: () =>
    ready &&
    !guide.active &&
    !newYearLetter.expanded &&
    !presence.sleeping &&
    presence.snapshot().expanded &&
    document.body.dataset.presence === 'portrait' &&
    avatarDetachPhase === 'attached' &&
    !document.body.dataset.avatarArriving &&
    (!director || renderedFrame?.id === director.base?.frameId) &&
    elements.sprite.complete &&
    elements.sprite.naturalWidth > 0,
  readyImage: () => portraitMouth.image(elements.sprite),
  interrupted: () =>
    Boolean(
      activeTurnId ||
        guide.active ||
        newYearLetter.expanded ||
        voiceBusy ||
        (presence.sleeping && backend.phase !== 'starting') ||
        presence.speaking ||
        elements.message.value.trim() ||
        microphoneText ||
        avatarDetachPhase !== 'attached',
    ),
  onChange: () => {
    if (!startupIntro?.active) director?.attend(performance.now(), true);
    redrawAvatar();
    signalFx?.invalidate();
    if (ready) controls();
    scheduleRegions();
  },
});
signalFx = new SignalFX({
  onGlitch: undefined,
  canvas: document.getElementById('signal-fx'),
  model: presence,
  sprite: elements.sprite,
  getSpriteImage: currentAvatarImage,
  frame: document.getElementById('portrait-panel'),
  audioLevel: () => voicePlayer.level,
  onLayout: () => {
    redrawAvatar();
    scheduleRegions();
    publishDesktopStatus();
  },
  onMovement: scheduleRegions,
  onFrame: animateCharacter,
  text: signalLabel,
});
signalFx.allowCharacterIdle = () => billArt(elements.sprite.src) && billIdleAllowed(true);
window.addEventListener('storage', ({ key }) => {
  if (key === billIdleKey || key === null) {
    billIdle?.reset();
    signalFx.invalidate();
  }
});
signalFx.allowCharacterGlitch = () =>
  billArt(elements.sprite.src) && billVisuals?.billMotionAllowed(true);
signalFx.prepareCharacter = (reduced, visible) => {
  const sprite = elements.sprite;
  if (!billVisuals) return false;
  const { billMood, billFrame } = billVisuals;
  if (!visible || !billArt(sprite.src) || portraitWave.image || presence.sleeping) {
    activeBillBurst = null;
    billIdle.reset();
    setBillTexture(null);
    return billArt(sprite.src);
  }
  const id = renderedFrame?.id ?? 'neutral';
  const reaction = tapReaction.face(performance.now(), reduced);
  const mood = billMood(id, reaction?.expression ?? headpat.expression ?? billExpression,
    meshDialogueMode(), presence.sleeping);
  const settings = signalFx.glitches.settings;
  const blocked = !billVisuals.billMotionAllowed(reduced);
  const frame = billFrame(activeBillBurst, performance.now(), id,
    blocked || (!activeBillBurst?.manual && (!settings.glitchEnabled || !settings.glitchStrength)));
  if (!frame) activeBillBurst = null;
  else if (!activeBillBurst.sounded) {
    activeBillBurst.sounded = true;
    billSound(activeBillBurst);
  }
  composeBill ??= billVisuals.billPortraitTexture();
  const idleTime = billIdle.sample(performance.now(), id,
    billIdleAllowed(reduced) && !document.hidden && meshDialogueMode() === 'idle' && !presence.interacting &&
    !reaction && !headpat.expression && !billTouchReaction && !musicAnimationReady(musicState),
    Boolean(frame), billPowerAllowed);
  setBillTexture(composeBill(sprite, id, mood, frame, idleTime));
  return true;
};
signalFx.onGlitch = (value) => {
  const pose = renderedFrame?.id ?? 'neutral';
  if (billVisuals && billArt(elements.sprite.src) && !presence.sleeping && avatarDetachPhase === 'attached') {
    const { billFrame, billBurst } = billVisuals;
    if (!billIdle.playing && !billFrame(activeBillBurst, value.start, pose)) {
      activeBillBurst = billBurst(nextBillGlitch(pose), value.start, value.settings.glitchStrength / 100, pose);
    }
  } else {
    activeBillBurst = null;
  }
  api.glitchFrame(value).catch(() => {});
};

// A local canvas keeps manual previews out of presence, IPC and the live schedule.
async function previewBillEffects() {
  const epoch = characterEpoch;
  const visuals = await loadBillVisuals();
  if (epoch !== characterEpoch) return;
  if (!visuals) throw new Error('Bill visuals unavailable');
  const image = await (frameImages ?? decodedImages).get('neutral', avatarPalette);
  if (epoch !== characterEpoch || document.querySelector('dialog[open]')) return;
  visuals.openBillPreview(image, ui.language, { autoplay: 'spectrum', onLayout: scheduleRegions });
}
window.addEventListener(
  'beforeunload',
  () => {
    cancelAvatarCentering();
    cancelAvatarZoom();
    startupIntro?.destroy();
    portraitWave.stop();
    headpat.clear();
    portraitMouth.dispose();
    frameImages?.cache.clear();
    decodedImages?.cache.clear();
    microphoneClient.stop();
    void musicClient.stop();
    musicNotes?.destroy();
    newYearLetter.dispose();
    holidayDecor.dispose();
    musicPose.clear();
    signalFx.destroy();
    voicePlayer.stop();
    subtitleController.dispose();
    replyVisibility.dispose();
    timeHUD.destroy();
    memoryHUD.destroy();
    unsubscribe();
    regionObserver.disconnect();
  },
  { once: true },
);

function configureCompanionScene(value) {
  companionSettings = value;
  applyWindowPresentation(value);
  updateAvatarScale();
  applyAvatarPalette(value.avatarColors);
  applyWindowLayout(value);
  replyVisibility.configure(value);
  presence.expandOnReply = value.expandOnReply !== false;
  memoryHUD.configure(value);
  signalFx?.configure(value);
  companionPanel.show(value);
  wakeFeedback.configure(value, () => api.wakeAudio());
}

function updateInterfaceCadence(value) {
  const limit = configureInterfaceAnimation(value, displayFrequency);
  document.body.dataset.interfaceAnimationSync = String(value.interfaceAnimationSync !== false);
  document.body.dataset.interfaceAnimationFps = String(limit ?? '');
}

function applyWindowPresentation(value) {
  configureSantaHat(characterRig === 'capri' && value.holidaySantaHat !== false);
  holidayDecor.configure(value);
  renderHolidayMode();
  document.body.toggleAttribute('data-hide-toolbar-model', value.showToolbarModel === false);
  document.body.toggleAttribute('data-hide-toolbar-context', value.showToolbarContext === false);
  if (value.showToolbarModel === false && !inferencePicker.menu.hidden) inferencePicker.close(false);
  updateInterfaceCadence(value);
}

function clearConversationView() {
  thinkingMode.clear();
  internetMode.clear();
  attachmentComposer?.clear();
  voicePlayer.stop();
  subtitleController.clear();
  syncReplyReplay();
  if (elements['history-panel'].contains(document.getSelection()?.anchorNode))
    document.getSelection().removeAllRanges();
  messages.clear();
  messageViews.clear();
  latestMessageId = activeAssistantId = null;
  elements.messages.replaceChildren();
  elements['history-empty'].hidden = false;
  updateHistoryClear();
  setPacketOrigin();
  setPacketInput();
}

function setCharacterIdentity(snapshot) {
  needsCharacter = snapshot.characters?.firstRun === true;
  characterMesh?.dispose();
  characterMesh = null;
  clearTimeout(meshReplyTimer);
  textMovingUntil = 0;
  characterEpoch = snapshot.characterEpoch;
  characterFrameAttempt = snapshot.characterFrameAttempt;
  useMannequinGeometry(snapshot.characterGeometry);
  characterRig = snapshot.characterRig ?? 'capri';
  character3dEnabled = snapshot.character3dEnabled !== false;
  character3dCompatibilityFailed = snapshot.character3dCompatibilityFailed === true;
  character3dFailed = false;
  characterGraphicsDismissed = false;
  document.body.dataset.characterRig = characterRig;
  configureSantaHat(characterRig === 'capri' && snapshot.companion?.holidaySantaHat !== false);
  const guideImage = document.querySelector('#capri-guide .guide-avatar img');
  const johnny = snapshot.characters?.active?.characterId === 'johnny';
  companionPanel.setCharacter(snapshot.characters?.active?.characterId);
  const bill = snapshot.characters?.active?.characterId === 'bill-cipher';
  billExpression = billTouchReaction = null;
  if (bill) void loadBillVisuals();
  presence.keepPortraitAtRest = bill;
  guideImage.src = bill ? 'character-previews/bill-cipher.webp'
    : johnny ? 'character-previews/johnny-guide.webp' : 'sprite.png';
  guideImage.toggleAttribute('data-headshot', johnny || bill);
  languagePanel.characterId = snapshot.characters?.active?.characterId ?? 'capri';
  showClipping(snapshot.clipping);
  languagePanel.localVoiceLabel = (id) =>
    bill && snapshot.speechPlatform === 'win32' && ['ru', 'en'].includes(id) &&
    snapshot.speechAvailability?.[id] ? 'Bill Cipher · Windows SAPI' : '';
  languagePanel.characterVoice = (id) =>
    snapshot.characters?.entries?.find((entry) => entry.id === languagePanel.characterId)
      ?.voices.find(({ language }) => language === id);
  const previousName = characterName;
  characterName = bill ? billName(ui.language) : snapshot.characterName ?? (characterRig === 'neutral' ? 'CapriCore' : 'Capri');
  if (characterName !== previousName) ui.apply(ui.language);
  guide.wakeIdentity = { characterName, wakeName: snapshot.microphone?.wakeName };
  guide.refresh();
  for (const label of document.querySelectorAll('[data-character-name]'))
    label.textContent = characterName.toUpperCase();
  renderCharacterGraphicsWarning();
}

function setCharacterArtwork(snapshot) {
  tapReaction.restore(snapshot.avatarTapLevel);
  if (characterRig === 'mesh3d' && character3dEnabled) {
    characterMesh = new CharacterMesh(elements['sprite-region'], () => ({
      visible: avatarDetachPhase === 'attached' && (presence.expanded || cameraPublisher.wantsFrame),
      poseEffects: avatarDetachPhase === 'attached' && presence.expanded ? companionSettings : null,
      ambient: !presence.sleeping && tapReaction.level !== 3,
      tapReaction: presence.sleeping ? null : tapReaction,
      mode: meshDialogueMode(),
      music: tapReaction.level !== 3 && guitarMusicActive(musicState) &&
        !activeTurnId && !presence.speaking ? musicState : null,
      mouth: presence.speaking ? Math.min(1, voicePlayer.level * 1.6 + meshMouthAperture(mouthShape) * .78) :
        meshDialogueMode() === 'talk' ? .5 + .4 * Math.sin(performance.now() * .015) : 0,
    }), () => {
      character3dFailed = true;
      renderCharacterGraphicsWarning();
    }, {
      software: snapshot.character3dSoftware === true,
      onFirstFrame: () => {
        if (!character3dFailed) return;
        character3dFailed = false;
        characterGraphicsDismissed = false;
        renderCharacterGraphicsWarning();
      },
      suspended: avatarDetachPhase === 'detached' || avatarDetachPhase === 'teleporting',
    });
  }
  avatarPlacement = validateAvatarLayout(snapshot.avatarLayout);
  for (const sprite of snapshot.avatars) avatars.set(sprite.id, sprite);
  if (snapshot.animation) {
    const frames = [...snapshot.animation.frames, ...(snapshot.musicArtwork?.frames ?? [])];
    frameCatalog = new Map(frames.map((frame) => [frame.id, frame]));
    frameImages = new SpriteImages(frames);
    director = new AnimationDirector({
      choices: snapshot.avatars,
      frames,
      clips: snapshot.animation.clips,
      settings: snapshot.animation.autonomy,
    });
    renderedFrame = frameCatalog.get('neutral');
    presence.autonomous = snapshot.animation.autonomy.enabled;
    if (snapshot.animation.autonomy.startExpanded || presence.keepPortraitAtRest) presence.reveal();
  } else decodedImages = new SpriteImages(snapshot.avatars);
  placementReady = true;
  if (director) avatarPlacement = centeredHomePlacement();
  redrawAvatar();
}

function showCharacterConversation(history) {
  for (const message of history) putMessage(message);
  const lastUserText = history.findLast((message) => message.role === 'user')?.text;
  if (lastUserText) setPacketInput(lastUserText);
  else setPacketInput('', 'Connection established.');
  const latestOrigin = history.at(-1)?.origin?.kind;
  setPacketOrigin(latestOrigin);
  if (latestOrigin === 'initiative') setPacketInput('', 'A thought of her own.');
  else if (latestOrigin === 'avatar-click') setPacketInput();
  elements['history-empty'].hidden = messages.size > 0;
  showSubtitles(history.findLast((message) => message.role === 'assistant'), true);
}

async function activateCharacterScene(epoch, attempt) {
  if (!ready || changingCharacter || !Number.isSafeInteger(epoch) || epoch <= characterEpoch)
    return;
  changingCharacter = true;
  try {
    const snapshot = await api.bootstrap();
    if (snapshot.characterEpoch !== epoch || snapshot.characterFrameAttempt !== attempt) return;
    ready = catalogReady = false;
    cancelAvatarCentering();
    cancelAvatarZoom();
    startupIntro?.cancel(false);
    portraitWave.stop();
    headpat.clear();
    portraitMouth.dispose();
    clearAvatarFaceRigs();
    avatarVisemes = new AvatarVisemes();
    musicAnimation.reset();
    musicPose.clear();
    musicNotes?.destroy();
    portraitBeatBody?.remove();
    portraitBeatBody = currentMusicMotion = null;
    elements['sprite-region'].removeAttribute('data-beat-body');
    poseSettle?.cancel();
    frameImages?.cache.clear();
    decodedImages?.cache.clear();
    document.getElementById('bill-preview')?.close();
    setBillTexture(null);
    composeBill = null;
    billIdle?.reset();
    activeBillBurst = null;
    frameImages = decodedImages = director = renderedFrame = null;
    frameCatalog.clear();
    avatars.clear();
    frameTicket++;
    frameSequence = 0;
    avatarRevision = wantedRevision = -1;
    wantedFrame = '';
    queuedSelection = desktopMouth = reportedAvatarFace = undefined;
    reportedImageFailures.clear();
    placementReady = false;
    presence.autonomous = false;
    presence.finish(presence.turnId);
    presence.playback({});
    activeTurnId = snapshot.activeTurnId;
    responsePaintStarts.clear();
    pendingMusicTools.clear();
    replyVisibility.dispose();
    replyVisibility.hold('history', !elements['history-panel'].hidden);
    clearConversationView();
    elements.message.value = '';
    followOutput = true;
    setCharacterIdentity(snapshot);
    applyCharacterLabels();
    avatarDisplayScale = snapshot.avatarDisplayScale ?? 1;
    displayFrequency = snapshot.displayFrequency ?? null;
    configureCompanionScene(snapshot.companion);
    // The main process retires the previous overlay during activation, when old avatar events are suppressed.
    updateAvatarDetachPhase(snapshot.avatarDetachPhase);
    showVoiceSettings(snapshot.voice);
    languagePanel.installed(snapshot.recognitionAvailability, snapshot.speechAvailability);
    backend = snapshot.backend;
    cameraPublisher.setState(snapshot.callCamera);
    musicNotes = new MusicNotesLayer(
      document.getElementById('avatar-viewport'), snapshot.musicArtwork?.notes ?? [],
    );
    setCharacterArtwork(snapshot);
    const selected = avatars.get(snapshot.avatar.id);
    if (!selected) throw Error('The character selection has no sprite.');
    const initial = frameImages
      ? await frameImages.get(selected.frameId, avatarPalette)
      : await decodedImages.get(selected.id, avatarPalette);
    if (epoch !== characterEpoch) return;
    const frame = frameCatalog.get(selected.frameId) ?? selected;
    renderedFrame = frame;
    elements.sprite.src = initial.src;
    elements.sprite.dataset.avatar = selected.id;
    elements.sprite.dataset.frame = frame.id;
    elements.sprite.dataset.pose = selected.pose;
    elements.sprite.dataset.framePose = frame.pose;
    elements.sprite.dataset.expression = selected.expression;
    updateSleepBreathing();
    showCharacterConversation(snapshot.messages);
    showStartupWarning(snapshot);
    catalogReady = true;
    if (!(await showAvatar(snapshot.avatar))) throw Error('The first frame could not be committed.');
    ready = true;
    updateAvatarDetachButton();
    signalFx?.invalidate();
    redrawAvatar();
    sizeInput();
    controls();
    resumeRestartedMicrophone();
  } finally {
    changingCharacter = false;
  }
}

try {
  const snapshot = await api.bootstrap();
  if (Number.isFinite(snapshot.interfaceVolumePreview))
    interfaceSounds.setVolume(snapshot.interfaceVolumePreview);
  holidayDecor.setNativeVisible(snapshot.companionVisible !== false);
  setCharacterIdentity(snapshot);
  if (snapshot.portraitFallback) signalFx.crt.disableForSession();
  cameraPublisher.setState(snapshot.callCamera);
  await prepareInterfaceLocale(snapshot.languages.interface);
  skillState = snapshot.skills ?? {};
  skillButtons.render(snapshot.skills);
  showApplicationAccess(snapshot.applicationAccess ?? { enabled: true });
  thinkingMode.configure(snapshot.thinking);
  internetMode.configure(snapshot.internet);
  showCodingMode(snapshot.coding);
  if (snapshot.musicListening) musicState = snapshot.musicListening;
  renderMusicState();
  musicNotes = new MusicNotesLayer(
    document.getElementById('avatar-viewport'),
    snapshot.musicArtwork?.notes ?? [],
  );
  allowModelCallAudio = snapshot.allowModelCallAudio === true;
  voicePlayer.setCallVoiceVolume(snapshot.callVoiceVolume);
  applyAudioRouting(snapshot.audioRouting);
  inference = snapshot.inference;
  attachmentVision = snapshot.attachmentVision === true;
  screenPanel.setVision(snapshot);
  applicationsPanel.showSpotify(snapshot.spotify);
  modelsPanel.show(snapshot.models);
  modelMemory = snapshot.modelMemory ?? 'ready';
  // A check can finish while the renderer loads its locale after bootstrap.
  const updateStatus = updatesPanel.value ?? snapshot.updates;
  updatesPanel.show(updateStatus);
  renderInstalledVersion(updateStatus);
  updateNotification.show(updateStatus);
  startupPanel.update(snapshot.startup);
  avatarDisplayScale = snapshot.avatarDisplayScale ?? 1;
  displayFrequency = snapshot.displayFrequency ?? null;
  configureCompanionScene(snapshot.companion);
  updateAvatarDetachPhase(snapshot.avatarDetachPhase);
  backend = snapshot.backend;
  activeTurnId = snapshot.activeTurnId;
  if (snapshot.presence?.pinned) {
    presence.pinned = true;
    presence.reveal();
  }
  showVoiceSettings(snapshot.voice);
  showPower(snapshot.power);
  voiceEffectsPanel.show(snapshot.voiceEffects);
  languagePanel.platform = snapshot.speechPlatform ?? 'win32';
  const voiceInput = languagePanel.platform === 'win32';
  if (guide.voiceInput !== voiceInput && !guide.active) {
    guide.voiceInput = voiceInput;
    guide.refresh();
  }
  languagePanel.installed(snapshot.recognitionAvailability, snapshot.speechAvailability);
  languagePanel.installStatus(snapshot.speechInstallation ?? { phase: 'idle' });
  languagePanel.show(snapshot.languages);
  modelsPanel.setConversationLanguage(snapshot.languages.conversation);
  billPowerAllowed = snapshot.billPowerAllowed === true;
  fileAccessPanel.show(snapshot.fileAccess);
  ui.apply(ui.language);
  applyCharacterLabels();
  renderInferenceLabel(inference, ui);
  updateNotification.refresh();
  applicationsPanel.show(snapshot.applications);
  initiativePanel.show(snapshot.initiative);
  initiativePanel.status(snapshot.awareness);
  screenPanel.status(snapshot.screen);
  screenPanel.observation(snapshot.screenObservation);
  screenPanel.settings(snapshot.screenSettings);
  inferencePrivacy(snapshot.inference, ui);
  timePanel.show(snapshot.time);
  timeHUD.show(snapshot.time);
  microphoneClient.settings(snapshot.microphone);
  voicePlayer.setMicrophoneGain(snapshot.microphone.microphoneGain);
  resumeMicrophoneAfterRestart = snapshot.microphone?.resumeAfterRestart === true;
  speechPanel.show(snapshot.speech);
  showDimmingSettings(snapshot.dimming);
  setCharacterArtwork(snapshot);
  catalogReady = true;
  await showAvatar(
    queuedSelection?.revision > snapshot.avatar.revision ? queuedSelection : snapshot.avatar,
  );
  queuedSelection = null;
  showCharacterConversation(snapshot.messages);
  if (snapshot.warning) showStartupWarning(snapshot);
  ready = true;
  // Core readiness can arrive before avatar decoding and restored preferences.
  // Expose completion of renderer initialization independently of backend phase.
  document.body.dataset.initialized = 'true';
  guide.setInstalledRelease(snapshot.updates.current, snapshot.offerPatchNotes);
  if (snapshot.offerBeginnerGuide && !snapshot.offerPatchNotes) guide.startOnLaunch();
  startupIntro.configure(snapshot.startupIntro);
  controls();
  resumeRestartedMicrophone();
  scheduleRegions();
} catch (error) {
  document.body.dataset.initializationFailed = 'true';
  console.error('Capri renderer initialization failed', error);
  startupIntro?.cancel();
  backend = { phase: 'offline', message: 'Capri could not initialize.' };
  notice('Restart Capri to restore the connection.');
  controls();
}
