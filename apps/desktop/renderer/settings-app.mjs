import { configureSantaHat } from './new-year/santa.mjs';
import { InferencePanel } from './inference-panel.mjs';
import { ExternalTtsPanel } from './external-tts-panel.mjs';
import { finishSettingsLoading, panelLoading } from './settings-loading.mjs';
import { KnowledgePanel } from './knowledge-panel.mjs';
import { WorkflowsPanel } from './workflows-panel.mjs';
import { CodingPanel } from './coding-panel.mjs';
import { ChessPanel } from './chess-panel.mjs';
import { UserToolsPanel } from './user-tools-panel.mjs';
import { inferencePrivacy } from './inference-privacy.mjs';
import { DiscordPanel } from './discord-panel.mjs';
import { createMobilePanel } from './mobile-panel.mjs';
import { createClippingPanel } from './clipping-panel.mjs';
import { TelegramPanel } from './telegram-panel.mjs';
import { MusicListeningPanel } from './music-listening-panel.mjs';
import { AudioRoutingPanel } from './audio-routing-panel.mjs';
import { bindAudioOutput, createAudioOutputContext } from './local-audio-output.mjs';
// SPDX-License-Identifier: GPL-3.0-only
import { InterfaceLanguage, validateLanguages } from './language-settings.mjs';
import { prepareInterfaceLocale } from './interface-translations.mjs';
import { LanguagePanel } from './language-panel.mjs';
import { CompanionPanel } from './companion-panel.mjs';
import { ModelsPanel } from './models-panel.mjs';
import { ModelDevicePanel } from './model-device-panel.mjs';
import { UpdatesPanel } from './updates-panel.mjs';
import { VoiceEffectsPanel } from './voice-effects-panel.mjs';
import { FileAccessPanel } from './file-access-panel.mjs';
import { ApplicationsPanel } from './applications-panel.mjs';
import { InitiativePanel } from './initiative-panel.mjs';
import { SpeechPanel } from './speech-panel.mjs';
import { AsrModelPanel } from './asr-model-panel.mjs';
import { microphoneConstraints } from './microphone.mjs';
import { screenObservationText, screenSourceLabel } from './screen-panel.mjs';
import { TimePanel } from './time-panel.mjs';
import { ConfirmationDialog } from './confirmation-dialog.mjs';
import { ConfirmationRequests } from './confirmation-requests.mjs';
import { settingsApi } from './settings-api.mjs';
import { COMPOSER_SKILLS } from '../../../packages/skills/src/settings-catalog.mjs';
import {
  TEXT_ATTACHMENTS,
  OFFICE_ATTACHMENTS,
  IMAGE_ATTACHMENTS,
  FRAME_ATTACHMENTS,
} from '../../../packages/skills/src/attachment-formats.mjs';
import { ButtonFeedback } from './button-feedback.mjs';
import { InterfaceSounds } from './interface-sounds.mjs';
import { animateInterface } from './interface-animation.mjs';
import { revealPanel } from './panel-reveal.mjs';
import { PanelFrames } from './panel-frames.mjs';
import {
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
  SKILL_BY_SECTION,
  settingsSection,
} from './settings-registry.mjs';
import { findSettings, indexSettings } from './settings-search.mjs';
import { avatarArtKey } from './avatar-colors.mjs';
import { SettingsLocation } from './settings-location.mjs';
import { SettingsGuide } from './settings-guide.mjs';
import { activeCharacterCopy } from './settings-copy.mjs';
import { interferenceFrame } from './presence-model.mjs';
import { CALL_VOICE_VOLUME_DEFAULT } from './call-audio-settings.mjs';
import { dimmingFeatherRatio } from './dimming-settings.mjs';
import { CAMERA_BACKGROUND_COLOR, CAMERA_HEIGHT, CAMERA_WIDTH } from '../call-camera-protocol.mjs';

let activeCharacterName = 'Capri';
const raw = window.capri,
  ui = new InterfaceLanguage({ copy: (...args) => activeCharacterCopy(...args, activeCharacterName) }),
  dirty = new Set(),
  writes = new Set();
const $ = (id) => document.getElementById(id);
const location = new SettingsLocation(SETTINGS_SECTIONS.map(([id]) => id));
let locationSuspended = false,
  locationTimer;
function rememberLocation() {
  clearTimeout(locationTimer);
  if (!current || busy || locationSuspended || $('capri-guide').open) return;
  location.remember(current, $('companion').scrollTop, $('settings-navigation').scrollTop);
}
function restoreLocation() {
  $('companion').scrollTop = location.top(current);
  $('settings-navigation').scrollTop = location.navigation;
}
for (const id of ['companion', 'settings-navigation'])
  $(id).addEventListener(
    'scroll',
    () => {
      if (busy || locationSuspended) return;
      clearTimeout(locationTimer);
      locationTimer = setTimeout(rememberLocation, 120);
    },
    { passive: true },
  );
window.addEventListener('beforeunload', rememberLocation);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) rememberLocation();
});
let current = null,
  busy = false,
  companion,
  language,
  noticeTimer,
  latest;
let revisions = {};
let firstContentFrame;
let closeRequested = false,
  closeShake,
  applyingDraft = false,
  resettingSettings = false,
  previewTimer,
  previewTail = Promise.resolve(),
  lastPreview;
const deferred = new Map();
const interfaceSounds = new InterfaceSounds();
new ButtonFeedback((button, sound) => {
  const section = button.dataset.section ?? button.dataset.resultSection;
  if (!section || section === current) void interfaceSounds.play(sound);
});
function notice(message = '') {
  message = String(message).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  clearTimeout(noticeTimer);
  $('settings-notice').textContent = ui.text(message);
  $('settings-notice').hidden = !message;
  if (message) noticeTimer = setTimeout(() => notice(), 10000);
}
const api = settingsApi(raw, {
  writes,
  revisions: () => revisions,
  saved: (panel) => {
    deferred.delete(panel);
  },
});
const confirm = new ConfirmationDialog({ ui, onChange: () => {} });
new PanelFrames(confirm.dialog);
const confirmationRequests = new ConfirmationRequests({
  dialog: confirm,
  prepare: async () => {
    // Applying a draft can itself ask for confirmation, such as a model restart.
    if (applyingDraft) return true;
    await Promise.allSettled([...writes]);
    return true;
  },
  respond: (value) => raw.confirmAction(value),
});
let restartRequest = null;
function settleRestart(proceed) {
  const id = restartRequest;
  if (id === null) return;
  restartRequest = null;
  void raw.settingsRestartResult({ id, proceed }).catch((error) => notice(error.message));
}
async function close(restartId = null) {
  settleRestart(false);
  restartRequest = restartId;
  if (settingsGuide.active) {
    settingsGuide.close();
    settleRestart(false);
    return;
  }
  if (applyingDraft || resettingSettings || document.querySelector('dialog[open]')) {
    settleRestart(false);
    return;
  }
  stopMicrophoneMonitor();
  companion.stopWakePreview();
  companion.stopTeleportPreviewSound();
  companion.stopDragLightningPreview();
  await Promise.allSettled([...writes]);
  if (restartRequest !== restartId) return;
  closeRequested = restartId === null;
  if (!syncDraftActions().length) {
    closeRequested = false;
    if (restartId !== null) return settleRestart(true);
    await finishClose();
    return;
  }
  $('settings-apply').focus({ preventScroll: true });
  closeShake?.cancel();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    closeShake = animateInterface(
      $('settings-draft-actions'),
      [0, -5, 5, -3, 2, 0].map((x) => ({ translate: x + 'px' })),
      { duration: 300, easing: 'ease-out' },
    );
    closeShake.id = 'capri-settings-draft-shake';
  }
}
const response = await fetch('index.html');
if (!response.ok) throw new Error('Settings forms unavailable');
const template = new DOMParser().parseFromString(await response.text(), 'text/html');
for (const form of template.querySelectorAll('.preferences-panel, #dimming-panel'))
  $('settings-forms').append(form.cloneNode(true));
const chess = new ChessPanel({
  api: raw.chess,
  ui,
  host: $('settings-forms'),
  onDraftChange: settingsChanged,
  onDraftBaseline: () => captureDrafts(chess.panel.id),
});
const general = document.createElement('section');
general.id = 'general-panel';
general.className = 'preferences-panel';
general.hidden = true;
general.innerHTML = `
  <h2>General</h2>
  <p id="general-status" role="status"></p>
  <div class="preferences-content">
  <section class="settings-card general-group" aria-labelledby="general-window-title">
    <h3 id="general-window-title">Window controls</h3>
    <div class="general-setting">
      <button type="button" data-window-action="hide" aria-describedby="general-hide-help">Hide to tray</button>
      <p id="general-hide-help">Hide the companion window. Bring it back from the system tray.</p>
    </div>
    <div class="general-setting">
      <button type="button" data-window-action="reset-avatar" aria-describedby="general-reset-avatar-help">Reset Capri position and zoom</button>
      <p id="general-reset-avatar-help">Restore Capri’s default position and zoom inside the window.</p>
    </div>
    <div class="general-setting">
      <button type="button" data-window-action="reset-position" aria-describedby="general-reset-position-help">Reset to bottom-right corner</button>
      <p id="general-reset-position-help">Move the companion window to the bottom-right of the primary display.</p>
    </div>
    <div class="general-setting general-switch-row">
      <button id="general-on-top" type="button" class="general-toggle" role="switch" aria-checked="false" aria-pressed="false" aria-describedby="general-on-top-help"><span>Always on top</span><span class="general-switch-track" aria-hidden="true"></span></button>
      <p id="general-on-top-help">Keep the companion window above other windows.</p>
    </div>
    <div class="general-setting general-switch-row">
      <button id="general-portrait" type="button" class="general-toggle" role="switch" aria-checked="false" aria-pressed="false" aria-describedby="general-portrait-help"><span>Keep portrait open</span><span class="general-switch-track" aria-hidden="true"></span></button>
      <p id="general-portrait-help">Keep the portrait visible. Turning this off restores the compact view.</p>
    </div>
    <div id="general-login-startup-row" class="general-setting general-switch-row" hidden>
      <button id="general-login-startup" type="button" class="general-toggle" role="switch" aria-checked="false" aria-pressed="false"><span>Start Capri at login</span><span class="general-switch-track" aria-hidden="true"></span></button>
      <p id="general-login-startup-approval" hidden>Allow Capri in Login Items in System Settings.</p>
    </div>
    <div class="general-setting general-switch-row">
      <button type="button" class="general-toggle" role="switch" data-window-action="focus-mode" aria-checked="false" aria-pressed="false" aria-describedby="general-focus-mode-help"><span>Focus mode</span><span class="general-switch-track" aria-hidden="true"></span></button>
      <p id="general-focus-mode-help">Hide both windows until you bring Capri back from the system tray.</p>
    </div>
  </section>
  <section class="settings-card general-group" aria-labelledby="general-session-title">
    <h3 id="general-session-title">Connection, sleep and quit</h3>
    <div class="general-setting">
      <button type="button" data-window-action="reconnect" aria-describedby="general-reconnect-help">Reconnect</button>
      <p id="general-reconnect-help">Retry the connection or wake Capri if she’s asleep.</p>
    </div>
    <div class="general-setting">
      <button type="button" data-window-action="sleep" aria-describedby="general-sleep-help">Sleep</button>
      <p id="general-sleep-help">Models will be loaded again when you wake Capri.</p>
    </div>
    <div class="general-setting">
      <button type="button" class="danger-action" data-window-action="quit" aria-describedby="general-quit-help">Quit and unload models</button>
      <p id="general-quit-help">Capri will close and unload the local models. Any active reply will stop.</p>
    </div>
  </section>
  <section class="settings-card general-group" aria-labelledby="general-reset-title">
    <h3 id="general-reset-title">Settings reset</h3>
    <div class="general-setting">
      <button type="button" class="danger-action" id="general-reset-settings" aria-describedby="general-reset-help">Reset settings to defaults</button>
      <p id="general-reset-help">Your conversations, memory, installed models, connections and permissions are kept.</p>
    </div>
  </section>
  </div>
`;
$('settings-forms').append(general);
const shared = {
  api,
  ui,
  onError: notice,
  onOpen: async (open) => {
    if (!open) {
      await close();
      return false;
    }
    return true;
  },
};
language = new LanguagePanel({
  ...shared,
  confirm,
  onChange: () => renderNavigation(),
  cpuVoice: (languageId) => models.voices.cpuVoice(languageId),
  openCpuVoice: async (languageId) => models.voices.openCpuVoice(languageId),
  openVoiceModels: async (languageId) => {
    await navigate('voice', 'local');
    if (current === 'voice') models.voices.focusLanguage(languageId);
  },
});
companion = new CompanionPanel({
  ...shared,
  previewGlitch: async settings => {
    if (language.characterId !== 'bill-cipher') return api.glitchPreview(settings);
    const gallery = latest.avatarGallery;
    const frame = gallery.frames.find(item => item.id === gallery.defaultId);
    if (!frame) throw new Error('Bill preview unavailable');
    const image = new Image();
    image.src = frame.url;
    const [visuals] = await Promise.all([import('./bill-visuals.mjs'), image.decode()]);
    if (language.characterId !== 'bill-cipher' || document.querySelector('dialog[open]')) return;
    visuals.openBillPreview(image, ui.language, {
      autoplay: 'spectrum',
      onPlay: (billVariant, billOrder) => api.glitchPreview({ ...settings, billVariant, billOrder }).catch(error => console.warn('Live preview failed', error)),
      strength: settings.glitchEnabled ? settings.glitchStrength / 100 : 0,
    });
  },
  confirm,
  wakeOutputDevice: () => audioPlaybackDevice,
  deferDrafts: true,
  onChange: () => {
    captureDrafts('companion-settings');
    syncDraftActions();
  },
});
const models = new ModelsPanel(shared),
  updates = new UpdatesPanel({
    ...shared,
    deferDrafts: true,
    onChannelSaved: ({ experimental, automatic }) => {
      updatesDraft.baseline = JSON.stringify({ experimental, automatic });
      syncDraftActions();
    },
  });
const inference = new InferencePanel({
  api,
  ui,
  onError: notice,
  onDraftChange: settingsChanged,
  onDraftBaseline: () => captureDrafts(inference.panel.id),
});
const voiceApi = new ExternalTtsPanel({
  api,
  ui,
  onDraftChange: settingsChanged,
  onDraftBaseline: () => captureDrafts(voiceApi.panel.id),
});
const audioRouting = new AudioRoutingPanel({
  api: raw,
  ui,
  onError: notice,
  interfaceSounds,
  onOpenSettings: async (section) => {
    await navigate(section);
    if (section === 'calls' && audioRouting.value?.routes?.call) {
      $('call-output-advanced').open = true;
      $('call-output-device').scrollIntoView({ block: 'center' });
    }
  },
});
$('settings-forms').append(audioRouting.panel);
let audioPlaybackDevice = '';
function showAudioRouting(snapshot) {
  if (!snapshot) return;
  audioRouting.show(snapshot);
  if (snapshot.routes) {
    const id = snapshot.routes.speaker ?? '';
    if (audioPlaybackDevice !== id) {
      stopMicrophoneMonitor();
      companion.stopWakePreview();
      companion.stopTeleportPreviewSound();
    }
    audioPlaybackDevice = id;
    interfaceSounds.setOutputDevice(id);
    voiceApi.setOutputDevice(id);
    models.voices.setOutputDevice(id);
    time.setOutputDevice(id);
  }
}
const knowledge = new KnowledgePanel({ api, ui, onError: notice });
const workflows = new WorkflowsPanel({ api, ui, onError: notice });
const coding = new CodingPanel({ api, ui, onError: notice });
const userTools = new UserToolsPanel({ api, ui, onError: notice });
let credits, developer, avatarGallery, charactersPanel, resourceMonitor;
let galleryArtKey = '';
const discord = new DiscordPanel(shared);
const mobile = createMobilePanel({ host: $('settings-forms'), ui, request: raw.mobile });
const clipping = createClippingPanel({
  host: $('settings-forms'),
  ui,
  request: raw.clipping,
  onDraftChange: settingsChanged,
});
const telegram = new TelegramPanel({ ...shared, onDraftChange: settingsChanged });
const music = new MusicListeningPanel({
  api,
  ui,
  onError: notice,
  revision: () => revisions.musicListening,
  onChange: () => {
    syncDraftActions();
    queuePreview();
  },
  onCommitted: (snapshot) => {
    if (snapshot.settingsVersions?.musicListening !== undefined)
      revisions.musicListening = snapshot.settingsVersions.musicListening;
    if (
      snapshot.settings &&
      ['enabled', 'notes', 'motion'].every((key) => music.draft()[key] === snapshot.settings[key])
    ) {
      deferred.delete(music.panel.id);
      captureDrafts(music.panel.id);
    }
    syncDraftActions();
    queuePreview();
  },
});
raw.onEvent((event) => {
  if (event.type === 'discord.presence') discord.status(event.settings);
});
const effects = new VoiceEffectsPanel({ ...shared, onSettings: () => {}, deferDrafts: true });
const files = new FileAccessPanel(shared),
  applications = new ApplicationsPanel({
    ...shared,
    deferDrafts: true,
    resumeApplicationAccess: async () => {
      const { id } = SKILL_BY_SECTION.applications;
      if (!skillState[id]?.enabled) {
        await raw.setSkill({ id, enabled: true });
        return raw.applicationAccess();
      }
      return raw.applicationAccess(true);
    },
  });
raw.onEvent((event) => {
  if (event.type === 'computer-access') applications.showComputerAccess(event.settings);
});
const initiative = new InitiativePanel({ ...shared, companion }),
  speech = new SpeechPanel(shared),
  asrModels = new AsrModelPanel({ ...shared, panel: $('asr-model-controls') }),
  time = new TimePanel(shared);

function skillPanel(section, ...controls) {
  const panel = document.createElement('section');
  panel.id = section + '-panel';
  panel.className = 'preferences-panel';
  panel.hidden = true;
  const heading = document.createElement('h2');
  heading.textContent = SKILL_BY_SECTION[section].name;
  const content = document.createElement('div');
  content.className = 'preferences-content';
  content.append(...controls);
  panel.append(heading, content);
  $('settings-forms').append(panel);
}

const reasoningSettings = document.createElement('div');
reasoningSettings.className = 'settings-card';
reasoningSettings.innerHTML = `<label for="reasoning-effort">Reasoning effort</label>
  <select id="reasoning-effort" aria-describedby="reasoning-effort-help">
    <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
  </select>
  <p id="reasoning-effort-help" class="settings-help">Higher effort gives supported models more time and tokens for difficult requests.</p>`;
skillPanel('reasoning', reasoningSettings);
const webSearchOptions = document.createElement('div');
webSearchOptions.className = 'settings-card';
webSearchOptions.innerHTML = `<label for="web-search-engine">Search engine</label>
  <select id="web-search-engine" aria-describedby="web-search-engine-help"><option value="duckduckgo">DuckDuckGo</option><option value="wikipedia">Wikipedia</option><option value="keenable">Keenable</option></select>
  <p id="web-search-engine-help" class="settings-help">Keenable uses its keyless public service by default. To use your own API key, set KEENABLE_API_KEY before launch. The default Keenable data policy logs searches in both modes.</p>
  <label for="web-search-sort">Result order</label>
  <select id="web-search-sort"><option value="relevance">Relevance</option><option value="title">Title (A–Z)</option></select>`;
const webSearchFilter = document.createElement('div');
webSearchFilter.className = 'settings-card';
webSearchFilter.innerHTML = `<label for="web-search-domains">Website domains</label>
  <input id="web-search-domains" type="text" maxlength="512" placeholder="example.org, example.com" aria-describedby="web-search-filter-help">
  <label><input type="checkbox" id="web-search-exclude"> Exclude these domains</label>
  <p id="web-search-filter-help" class="settings-help">Enter domains to keep only results from those sites. Leave empty for all websites.</p>`;
const webSearchActions = document.createElement('div');
webSearchActions.className = 'settings-actions';
webSearchActions.innerHTML =
  '<button id="web-search-save" type="button">Save search settings</button>';
skillPanel('web-search', webSearchOptions, webSearchFilter, webSearchActions);
const attachmentFormats = document.createElement('div');
attachmentFormats.className = 'settings-card';
attachmentFormats.innerHTML = `
  <h3>Formats supported by the current model</h3>
  <dl>
    <dt>Documents</dt><dd data-untranslated>${[...TEXT_ATTACHMENTS, ...Object.keys(OFFICE_ATTACHMENTS)].map((ext) => '.' + ext).join(', ')}</dd>
    <dt>Images</dt><dd id="attachment-format-images"></dd>
    <dt>GIF and video frames</dt><dd id="attachment-format-frames"></dd>
  </dl>`;
skillPanel('attachments', attachmentFormats);
function showAttachmentFormats(vision) {
  for (const [id, formats] of [
    ['attachment-format-images', IMAGE_ATTACHMENTS],
    ['attachment-format-frames', FRAME_ATTACHMENTS],
  ]) {
    $(id).textContent = vision
      ? formats.map((ext) => '.' + ext).join(', ')
      : ui.text('The active model cannot read images or video frames.');
  }
}
reasoningSettings.querySelector('select').onchange = ({ currentTarget }) =>
  void changeSkill(SKILL_BY_SECTION.reasoning, { effort: currentTarget.value });
$('web-search-save').hidden = true;
for (const id of ['web-search-engine', 'web-search-sort', 'web-search-domains', 'web-search-exclude'])
  $(id).oninput = () =>
    changeSkill(SKILL_BY_SECTION['web-search'], {
    search: {
      engine: $('web-search-engine').value,
      sort: $('web-search-sort').value,
      domains: $('web-search-domains').value,
      exclude: $('web-search-exclude').checked,
    },
  });
skillPanel('private-memory', $('private-memory-controls'));
const spotifyAccess = applications.panel.querySelector('.spotify-access');
spotifyAccess.classList.add('settings-card');
skillPanel('spotify', spotifyAccess);
const youtubeMusicAccess = document.createElement('section');
youtubeMusicAccess.className = 'settings-card';
youtubeMusicAccess.innerHTML = `
  <p id="youtube-music-help">Use YouTube Music in your browser. Sign in there to use your account. Capri controls only the YouTube Music tab.</p>
  <label><input id="youtube-music-preferred" type="checkbox"> <span>Use YouTube Music for music requests</span></label>
  <div class="settings-actions">
    <button id="youtube-music-open" type="button" aria-describedby="youtube-music-help">Open YouTube Music</button>
    <button id="youtube-music-check" type="button">Verify connection</button>
  </div>
  <p id="youtube-music-status" role="status" data-untranslated></p>`;
skillPanel('youtube-music', youtubeMusicAccess);
const youtubeMusicSkill = SKILL_BY_SECTION['youtube-music'];
let youtubeMusicStatus = '';
let youtubeMusicRequest;
function showYouTubeMusicSettings() {
  const saved = skillState[youtubeMusicSkill.id];
  const pending = pendingSkills.get(youtubeMusicSkill.id);
  const enabled = (pending?.enabled ?? saved?.enabled) === true;
  const preferred = $('youtube-music-preferred');
  preferred.checked = (pending?.preferred ?? saved?.preferred) === true;
  preferred.disabled = !enabled;
  $('youtube-music-open').disabled = $('youtube-music-check').disabled =
    !enabled || Boolean(youtubeMusicRequest || pending);
  const status =
    youtubeMusicRequest?.op === 'verify'
      ? 'Checking YouTube Music connection…'
      : youtubeMusicStatus || 'YouTube Music control is enabled.';
  $('youtube-music-status').textContent = ui.text(
    enabled ? status : 'Enable YouTube Music in Settings → Skills first.',
  );
}
async function runYouTubeMusic(op) {
  if (youtubeMusicRequest || !skillState[youtubeMusicSkill.id]?.enabled) return;
  const request = { op };
  youtubeMusicRequest = request;
  showYouTubeMusicSettings();
  try {
    const result = await raw.youtubeMusic(request);
    if (youtubeMusicRequest === request) youtubeMusicStatus = result.message;
  } catch {
    if (youtubeMusicRequest === request)
      youtubeMusicStatus = 'YouTube Music did not confirm this action. Check the player.';
  } finally {
    if (youtubeMusicRequest === request) {
      youtubeMusicRequest = undefined;
      showYouTubeMusicSettings();
    }
  }
}
$('youtube-music-open').onclick = () => void runYouTubeMusic('open');
$('youtube-music-check').onclick = () => void runYouTubeMusic('verify');
$('youtube-music-preferred').onchange = ({ currentTarget }) =>
  void changeSkill(youtubeMusicSkill, { preferred: currentTarget.checked });
const calculatorPermission = $('application-calculator').closest('label');
const calculatorDisplay = document.createElement('label');
calculatorDisplay.innerHTML =
  '<input id="calculator-show-window" type="checkbox"> <span>Show calculations in Windows Calculator</span>';
calculatorDisplay.querySelector('input').onchange = ({ currentTarget }) =>
  void changeSkill(SKILL_BY_SECTION.calculator, { showWindow: currentTarget.checked });
const calculatorCard = document.createElement('div');
calculatorCard.className = 'settings-card';
calculatorCard.append(calculatorDisplay);
skillPanel('calculator', calculatorCard);
calculatorPermission.nextElementSibling.remove();
calculatorPermission.hidden = true;
calculatorPermission.setAttribute('aria-hidden', 'true');
$('application-access-pause').closest('.settings-card').hidden = true;
$('application-access-pause').closest('.settings-card').setAttribute('aria-hidden', 'true');
$('brain-enabled').closest('label').hidden = true;
$('brain-enabled').closest('label').setAttribute('aria-hidden', 'true');
$('discord-enabled').closest('label').hidden = true;
$('discord-enabled').closest('label').setAttribute('aria-hidden', 'true');
const voiceContent = effects.panel.querySelector('.preferences-content');
const deliveryCard = document.createElement('section');
deliveryCard.id = 'voice-delivery-card';
deliveryCard.className = 'settings-card';
deliveryCard.hidden = true;
deliveryCard.innerHTML = `
  <label for="voice-delivery-mode">Breeze TTS playback</label>
  <select id="voice-delivery-mode" aria-describedby="voice-delivery-help">
    <option value="stream">Sentence by sentence</option>
    <option value="buffered">Prepare all audio first</option>
    <option value="synchronized">Start text and voice together</option>
  </select>
  <p id="voice-delivery-help" class="settings-help">Preparing the whole reply adds a longer wait before speech, then plays it without waiting for each sentence.</p>`;
const deliveryMode = deliveryCard.querySelector('#voice-delivery-mode');
function showVoiceDelivery(mode) {
  const available = [...deliveryMode.options].some((option) => option.value === mode);
  deliveryMode.value = available ? mode : 'stream';
}
const replayCard = document.createElement('section');
replayCard.id = 'voice-replay-card';
replayCard.className = 'settings-card';
replayCard.innerHTML = `
  <h3>Reply audio cache</h3>
  <label for="voice-replay-count">Recent replies to keep</label>
  <input id="voice-replay-count" type="number" min="0" max="20" step="1"
         aria-describedby="voice-replay-help" />
  <p id="voice-replay-help" class="settings-help">Keep generated audio until the app closes. Set to 0 to turn off caching.</p>`;
$('voice-effects-card').before(replayCard);
const replayCount = $('voice-replay-count');
function showReplayCache(count) {
  if (Number.isInteger(count)) replayCount.value = String(count);
}
function moveLanguageControls(id, host) {
  const card = $('language-' + id + '-controls');
  host.prepend(card);
  return card;
}
const voiceLanguageControls = moveLanguageControls('speech', voiceContent);
const recognitionLanguageControls = moveLanguageControls(
  'recognition',
  speech.panel.querySelector('.preferences-content'),
);
const speechInstallation = document.createElement('div');
speechInstallation.append(
  $('language-install-speech').closest('.settings-actions'),
  $('language-install-details'),
  $('language-install-progress'),
);
voiceLanguageControls.lastElementChild.before(speechInstallation);
const effectHeading = document.createElement('h3');
effectHeading.textContent = 'Voice effects';
$('voice-effects-card').prepend(effectHeading);
const voiceSources = document.createElement('div');
voiceSources.className = 'settings-card';
voiceSources.innerHTML = `
  <p id="voice-source-status" role="status"></p>
  <div class="settings-actions" role="group" aria-label="Current voice source">
    <button id="voice-source-local" type="button" aria-controls="voice-local-settings">Local</button>
    <button id="voice-source-api" type="button" aria-controls="external-tts-panel">Voice API</button>
  </div>`;
const localVoicePanel = document.createElement('div');
localVoicePanel.id = 'voice-local-settings';
localVoicePanel.className = 'settings-stack';
localVoicePanel.innerHTML =
  '<div class="settings-actions" id="voice-use-local-actions" hidden><button id="voice-use-local" type="button">Use local voice</button></div>';
voiceLanguageControls.before(voiceSources, localVoicePanel, voiceApi.panel);
localVoicePanel.append(voiceLanguageControls);
const spokenDevices = new ModelDevicePanel({
  api, ui, host: localVoicePanel, onError: notice, voiceOnly: true,
});
models.bindRestartDraft(spokenDevices);
localVoicePanel.append(deliveryCard, models.voices.panel);
voiceApi.panel.classList.remove('preferences-panel');
voiceApi.panel.classList.add('skill-embedded-panel');
delete voiceApi.panel.dataset.panelCut;
function preferredVoiceSource() {
  if (voiceApi.value?.enabled) return 'api';
  if (language.platform === 'darwin') return 'api';
  if (language.characterId === 'capri') return 'local';
  const id = language.draft().conversation;
  return language.localVoiceLabel?.(id) || language.characterVoice?.(id) ? 'local' : 'api';
}
language.localVoiceLabel = (id) => {
  if (language.characterId === 'bill-cipher' && language.platform === 'win32' &&
      id === 'ru' && language.speechAvailability?.[id])
    return ui.language?.startsWith('ru') ? 'Билл Шифр · Chatterbox Multilingual v3' : 'Bill Cipher · Chatterbox Multilingual v3';
  const catalog = models.voices.value;
  if (!catalog || catalog.characterId !== language.characterId) return '';
  const choices = catalog.models.filter((m) => m.installed && m.languages.includes(id));
  const selected = catalog.selections[id];
  const model = catalog.characterId === 'johnny'
    ? choices.find((m) => m.id === (selected ?? catalog.defaults[id] ?? catalog.defaults.multilingual))
    : choices.find((m) => m.id === selected) ?? choices[0];
  return model?.name ?? '';
};
language.characterVoice = (id) => {
  const catalog = models.voices.value;
  if (catalog?.characterId === language.characterId) {
    const selected = catalog.selections[id] ?? catalog.defaults[id] ?? catalog.defaults.multilingual;
    const standard = catalog.models.find(
      (model) => model.voiceIdentity === 'standard' && model.id === selected && model.languages.includes(id),
    );
    if (standard) return standard;
  }
  return latest?.characters?.entries?.find((entry) => entry.id === language.characterId)
    ?.voices.find(({ language }) => language === id);
};
function showVoiceSource(page) {
  $('voice-source-local').setAttribute('aria-pressed', String(page === 'local'));
  $('voice-source-api').setAttribute('aria-pressed', String(page === 'api'));
  localVoicePanel.hidden = page !== 'local';
  voiceApi.panel.hidden = page !== 'api';
}
$('voice-source-local').onclick = () => showVoiceSource('local');
$('voice-source-api').onclick = () => showVoiceSource('api');
models.voices.openVoiceApi = () => {
  showVoiceSource('api');
  $('voice-source-api').focus();
};
$('voice-use-local').onclick = () => void voiceApi.setEnabled(false);
voiceApi.onSourceChange = (cloud, busy) => {
  $('voice-source-status').textContent =
    ui.text('Current voice source') + ' · ' + ui.text(cloud ? 'Cloud voice' : 'Local');
  $('voice-use-local-actions').hidden = !cloud;
  $('voice-use-local').disabled = busy;
};
const drafts = [];
function addDraft(section, panel, read, apply, discard, preview) {
  const draft = { section, panel, read, apply, discard, preview, baseline: undefined };
  drafts.push(draft);
  return draft;
}
function fieldsValue(roots, include = () => true) {
  return JSON.stringify(
    roots.flatMap((root) =>
      [...root.querySelectorAll('input:not([type="file"]), select, textarea')]
        .filter(include)
        .map((field) => [
          field.id,
          field.type === 'checkbox' || field.type === 'radio' ? field.checked : field.value,
        ]),
    ),
  );
}
function captureDrafts(panel) {
  for (const draft of drafts)
    if (
      draft.panel === panel ||
      (!panel &&
        draft.baseline === undefined &&
        (draft.section === current ||
          (draft.panel === companion.panel.id && current === 'initiative')))
    )
      draft.baseline = draft.read();
}
function syncDraftActions() {
  const changes = drafts.filter(
    (draft) => draft.baseline !== undefined && draft.baseline !== draft.read(),
  );
  dirty.clear();
  for (const draft of changes) dirty.add(draft.panel);
  document.body.toggleAttribute('data-unsaved-settings', changes.length > 0 || writes.size > 0);
  $('settings-draft-actions').hidden = !changes.length;
  const restarting = changes.some(
    ({ panel }) => panel === 'model-restart' || (panel === inference.panel.id && inference.requiresRestart?.()),
  );
  $('settings-apply').textContent = ui.text(restarting ? 'Apply and restart' : 'Apply changes');
  const locked = applyingDraft || resettingSettings;
  for (const id of ['settings-discard', 'settings-apply', 'settings-window-close'])
    $(id).disabled = locked;
  return changes;
}
function settingsChanged() {
  if (applyingDraft || resettingSettings) return;
  settleRestart(false);
  closeRequested = false;
  syncDraftActions();
  queuePreview();
}
function queuePreview(immediate = false) {
  clearTimeout(previewTimer);
  if (resettingSettings) return previewTail;
  if (!immediate) {
    previewTimer = setTimeout(
      () => void queuePreview(true).catch((error) => notice(error.message)),
      55,
    );
    return;
  }
  let value;
  try {
    value = Object.assign({}, ...syncDraftActions().map(({ preview }) => preview?.()));
    if (['companion', 'personality', 'style'].some((key) => Object.hasOwn(value, key)))
      value.characterEpoch = latest.characterEpoch;
  } catch (error) {
    return Promise.reject(error);
  }
  const encoded = JSON.stringify(value);
  if (encoded === lastPreview) return previewTail;
  lastPreview = encoded;
  previewTail = previewTail
    .catch(() => {})
    .then(async () => {
      if ((await raw.settingsPreview(value)) === false && lastPreview === encoded)
        lastPreview = undefined;
    })
    .catch((error) => {
      if (lastPreview === encoded) lastPreview = undefined;
      throw error;
    });
  return previewTail;
}
async function finishClose() {
  developer?.close();
  rememberLocation();
  locationSuspended = true;
  inference.clear();
  voiceApi.clear();
  companion.savedMemory.close();
  await models.voices.stopPreview();
  clearTimeout(previewTimer);
  await previewTail.catch(() => {});
  await raw.closeSettings();
  lastPreview = undefined;
}
async function resolveDrafts(save) {
  if (applyingDraft || resettingSettings) return;
  const changes = syncDraftActions();
  if (!changes.length) return;
  const closeAfterDiscard = closeRequested && !save;
  applyingDraft = true;
  $('settings-forms').inert = true;
  syncDraftActions();
  let resolved = false;
  let failed;
  try {
    clearTimeout(previewTimer);
    await previewTail.catch(() => {});
    const modelChange = save && changes.find(({ panel }) => panel === 'model-restart');
    const queue = modelChange ? changes.filter((draft) => draft !== modelChange) : changes;
    const bundled = modelChange && changes.some(({ panel }) => panel === inference.panel.id)
      && inference.requiresRestart?.();
    if (modelChange && !bundled) queue.push(modelChange);
    for (const draft of queue) {
      failed = draft;
      const combined = bundled && draft.panel === inference.panel.id;
      const result = save ? await draft.apply(combined ? models.restartDraft() : undefined) : await draft.discard();
      if (result === false) break;
      draft.baseline = draft.read();
      if (combined) modelChange.baseline = modelChange.read();
      failed = undefined;
    }
    if (!failed && !save) {
      revisions = await raw.settingsVersions();
      deferred.clear();
    }
    resolved = !failed;
  } catch (error) {
    notice(error.message);
  } finally {
    applyingDraft = false;
    if (resolved) closeRequested = false;
    $('settings-forms').inert = false;
    syncDraftActions();
  }
  if (resolved) {
    if (closeAfterDiscard) await finishClose();
    else {
      $('settings-window-close').focus({ preventScroll: true });
      try {
        await queuePreview(true);
        settleRestart(!syncDraftActions().length && !writes.size);
      } catch (error) {
        settleRestart(false);
        notice(error.message);
      }
    }
  } else {
    settleRestart(false);
    if (failed && failed.section !== current) await navigate(failed.section);
    void queuePreview(true).catch((error) => notice(error.message));
  }
}
$('settings-discard').onclick = () => resolveDrafts(false);
$('settings-apply').onclick = () => resolveDrafts(true);
const contents = companion.panel.querySelector('[data-companion-tab="settings"]');
const groups = new Map(
  [...contents.querySelectorAll(':scope > [data-companion-group]')].map((group) => [
    group.dataset.companionGroup,
    group,
  ]),
);
const avatarColorsCard = groups.get('Capri colors');
const johnnyDesktopSize = $('johnny-desktop-size-control');
const companionSettingAvailable = (node) =>
  (language.characterId === 'capri' || !avatarColorsCard.contains(node)) &&
  (language.characterId === 'johnny' || !johnnyDesktopSize.contains(node));
companion.replySettings = $('reply-visibility-settings');
const replyCard = document.createElement('section');
replyCard.className = 'settings-card general-group';
replyCard.append(companion.replySettings);
$('general-window-title').parentElement.after(replyCard);
// Keep one set of motion controls and one draft; legacy deep links resolve to Window.
const windowDimming = $('dimming-panel');
windowDimming.querySelector('.settings-heading')?.setAttribute('hidden', '');
delete windowDimming.dataset.panelCut;
const dimmingTitle = document.createElement('h3');
dimmingTitle.textContent = 'Window dimming';
windowDimming.querySelector('.settings-card').prepend(dimmingTitle);
groups.get('Window motion').after(windowDimming);
const reminderSettings = groups.get('Reminders');
companion.reminderSettings = reminderSettings;
groups.delete('Reminders');
time.panel.querySelector('.preferences-content').append(reminderSettings);
const companionSections = new Map(
  Object.entries({
    appearance: [
      'Visual glitch',
      'Interface theme',
      'Portrait',
      'Capri colors',
      'Desktop presentation',
      'System resource usage',
    ],
    window: ['Window layout', 'Window motion', 'Holiday decorations'],
    teleport: ['Teleport effects', 'Drag lightning', 'Avatar attachment zones'],
    personality: ['Conversation', 'Hands-free conversation', 'Personality'],
    dialogue: ['Saved memories', 'Memory controls'],
    'avatar-skill': ['Avatar click reactions'],
    microphone: ['Wake acknowledgement'],
  }).map(([section, headings]) => [
    section,
    [...groups]
      .filter(([label]) => headings.some((name) => label.startsWith(name)))
      .map(([, node]) => node),
  ]),
);
const automaticMemory = document.createElement('label');
automaticMemory.innerHTML =
  '<input id="memory-automatic" type="checkbox"> <span>Let Capri save useful preferences automatically</span>';
automaticMemory.querySelector('input').onchange = ({ currentTarget }) =>
  void changeSkill(SKILL_BY_SECTION.dialogue, { automatic: currentTarget.checked });
const automaticMemoryHelp = document.createElement('p');
automaticMemoryHelp.className = 'settings-help';
automaticMemoryHelp.textContent =
  'The active model may check short statements about your preferences after a reply. You can edit or delete saved facts here.';
const savedMemory = groups.get('Saved memories');
const memoryReadiness = document.createElement('p');
memoryReadiness.className = 'settings-help';
memoryReadiness.hidden = true;
memoryReadiness.setAttribute('role', 'status');
savedMemory.querySelector('h3').after(automaticMemory, automaticMemoryHelp, memoryReadiness);
function showMemoryReadiness(capabilities) {
  memoryReadiness.hidden = capabilities?.memory?.phase !== 'unavailable';
  memoryReadiness.textContent = memoryReadiness.hidden
    ? ''
    : ui.text('Conversation memory') + ' · ' + ui.text('Local') + ' · ' + ui.text('Unavailable');
}
const micGroup = document.createElement('div');
micGroup.className = 'settings-card';
micGroup.innerHTML = `
  <label for="settings-audio-device">Microphone input</label>
  <select id="settings-audio-device"></select>
  <button id="settings-device-refresh" type="button">Refresh devices</button>
  <div class="microphone-monitor-row">
    <label class="skill-display-control"><input id="settings-microphone-monitor" type="checkbox" role="switch" aria-describedby="settings-microphone-monitor-help"><span>Listen to microphone</span></label>
    <meter id="settings-microphone-level" min="0" max="1" high="0.95" optimum="0" value="0" aria-label="Microphone level"></meter>
  </div>
  <p id="settings-microphone-monitor-help" class="settings-help">Use headphones to avoid feedback.</p>
  <label class="microphone-gain-label" for="settings-microphone-gain"><span>Microphone gain</span><output id="settings-microphone-gain-value" for="settings-microphone-gain"></output></label>
  <input id="settings-microphone-gain" type="range" step="1">`;
(speech.panel.querySelector('.preferences-content') ?? speech.panel).prepend(micGroup);
const microphoneDevice = $('settings-audio-device');
const microphoneMonitor = $('settings-microphone-monitor');
const microphoneLevel = $('settings-microphone-level');
const microphoneGain = $('settings-microphone-gain');
let monitorRun;
speech.bindGain(microphoneGain, $('settings-microphone-gain-value'), () => {
  const run = monitorRun;
  if (run?.gain)
    run.gain.gain.setTargetAtTime(
      Number(microphoneGain.value) / 100,
      run.context.currentTime,
      0.015,
    );
});
function stopMicrophoneMonitor() {
  const run = monitorRun;
  monitorRun = undefined;
  microphoneMonitor.checked = false;
  microphoneLevel.value = 0;
  if (!run) return;
  void raw.setMicrophoneMonitor(false).catch(() => {});
  clearTimeout(run.timer);
  clearInterval(run.meter);
  for (const track of run.stream?.getTracks() ?? []) track.stop();
  void run.context?.close().catch(() => {});
}
async function startMicrophoneMonitor() {
  if (monitorRun) return;
  const run = (monitorRun = {});
  const deviceId = microphoneDevice.value;
  const fail = (error) => {
    if (monitorRun !== run) return;
    stopMicrophoneMonitor();
    notice(
      error?.code === 'CAPRI_SPEAKER_OUTPUT'
        ? error.message
        : ['NotAllowedError', 'SecurityError'].includes(error?.name)
          ? 'Microphone access was denied. Check Windows microphone access for desktop apps.'
          : 'The microphone could not start.',
    );
  };
  try {
    run.context = createAudioOutputContext(audioPlaybackDevice, { latencyHint: 'interactive' });
    const resumed = bindAudioOutput(run.context, audioPlaybackDevice).then(() =>
      run.context.resume(),
    );
    void resumed.catch(fail);
    run.timer = setTimeout(() => fail(), 10000);
    if (!(await raw.setMicrophoneMonitor(true))) throw new Error('Microphone preview unavailable');
    if (monitorRun !== run) return;
    const stream = await navigator.mediaDevices.getUserMedia(microphoneConstraints(deviceId));
    if (monitorRun !== run) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    run.stream = stream;
    const track = stream.getAudioTracks()[0];
    if (track?.readyState !== 'live') throw new Error('Microphone unavailable');
    track.addEventListener('ended', () => fail(), { once: true });
    await resumed;
    if (monitorRun !== run) return;
    const gain = (run.gain = run.context.createGain());
    gain.gain.value = Number(microphoneGain.value) / 100;
    const analyser = run.context.createAnalyser();
    analyser.fftSize = 1024;
    const samples = new Float32Array(analyser.fftSize);
    const playback = run.context.createGain();
    playback.gain.value = 0.3;
    run.context
      .createMediaStreamSource(stream)
      .connect(gain)
      .connect(analyser)
      .connect(playback)
      .connect(run.context.destination);
    run.meter = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
      microphoneLevel.value = Math.min(1, Math.max(peak, microphoneLevel.value * 0.72));
    }, 50);
    clearTimeout(run.timer);
  } catch (error) {
    fail(error);
  }
}
microphoneMonitor.onchange = () => {
  if (microphoneMonitor.checked) void startMicrophoneMonitor();
  else stopMicrophoneMonitor();
};
microphoneDevice.addEventListener('change', stopMicrophoneMonitor);
window.addEventListener('pagehide', stopMicrophoneMonitor);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopMicrophoneMonitor();
});
let savedMicrophoneDevice = '';
async function devices() {
  try {
    const value = await raw.microphoneDevices();
    const select = microphoneDevice;
    const draft = dirty.has('microphone-device') ? select.value : undefined;
    select.replaceChildren();
    const fallback = document.createElement('option');
    fallback.value = '';
    fallback.dataset.uiKey = 'System default';
    fallback.textContent = ui.text('System default');
    select.append(fallback);
    for (const row of value.devices) {
      const option = document.createElement('option');
      option.value = row.deviceId;
      if (row.deviceLabel) option.dataset.untranslated = '';
      option.textContent = row.deviceLabel || ui.text('Microphone');
      select.append(option);
    }
    if (
      value.selection.deviceId &&
      !value.devices.some((row) => row.deviceId === value.selection.deviceId)
    ) {
      const unavailable = document.createElement('option');
      unavailable.value = value.selection.deviceId;
      unavailable.dataset.uiKey = 'Unavailable — {device}';
      unavailable.dataset.deviceName = value.selection.deviceLabel;
      unavailable.textContent = ui.text('Unavailable — {device}', {
        device: value.selection.deviceLabel,
      });
      unavailable.disabled = true;
      select.append(unavailable);
    }
    savedMicrophoneDevice = value.selection.deviceId ?? value.selection.inputDeviceId ?? '';
    const keepDraft = [...select.options].some((row) => row.value === draft);
    select.value = keepDraft ? draft : savedMicrophoneDevice;
    if (!keepDraft) captureDrafts('microphone-device');
    syncDraftActions();
  } catch (error) {
    notice(error.message);
  }
}
$('settings-device-refresh').onclick = () => {
  stopMicrophoneMonitor();
  void devices();
};
let callCamera = {},
  cameraRequest,
  cameraBackgroundBusy = false,
  cameraBackgroundDraft,
  cameraBackgroundVersion = 0;
const cameraPreview = $('call-camera-preview');
cameraPreview.width = CAMERA_WIDTH;
cameraPreview.height = CAMERA_HEIGHT;
let settingsVisible = false,
  cameraPreviewInView = false,
  cameraPreviewRequested = false,
  cameraPreviewRevision = 0;

function syncCameraPreview() {
  const requested = settingsVisible && cameraPreviewInView && callCamera.supported === true;
  if (requested === cameraPreviewRequested) return;
  cameraPreviewRequested = requested;
  cameraPreviewRevision++;
  if (!requested) cameraPreview.width = CAMERA_WIDTH;
  void raw.setCameraPreview(requested).catch(() => {});
}

new IntersectionObserver(([entry]) => {
  cameraPreviewInView = entry.isIntersecting;
  syncCameraPreview();
}).observe(cameraPreview);

async function drawCameraPreview(bytes) {
  if (!cameraPreviewRequested || cameraBackgroundDraft) return;
  const revision = ++cameraPreviewRevision;
  const frame = await createImageBitmap(new Blob([bytes], { type: 'image/png' })).catch(() => null);
  if (!frame) return;
  if (revision === cameraPreviewRevision) cameraPreview.getContext('2d')?.drawImage(frame, 0, 0);
  frame.close();
}

async function drawCameraBackgroundDraft() {
  const draft = cameraBackgroundDraft;
  if (!draft) return;
  const revision = ++cameraPreviewRevision;
  const context = cameraPreview.getContext('2d');
  if (!context) return;
  context.fillStyle = draft.color ?? callCamera.background?.color ?? CAMERA_BACKGROUND_COLOR;
  context.fillRect(0, 0, CAMERA_WIDTH, CAMERA_HEIGHT);
  if (!draft.image) return;
  const image = await createImageBitmap(new Blob([draft.image], { type: 'image/png' })).catch(() => null);
  if (!image) return;
  if (revision === cameraPreviewRevision) context.drawImage(image, 0, 0);
  image.close();
}

function showCallCamera() {
  const input = $('call-camera-enabled');
  const skillEnabled = skillState['capri.voice-calls']?.enabled === true;
  const pending = cameraRequest !== undefined || callCamera.pending === true;
  input.checked = cameraRequest ?? callCamera.enabled === true;
  input.disabled = !callCamera.supported || !skillEnabled || pending;
  $('call-camera-card').setAttribute('aria-busy', String(pending || cameraBackgroundBusy));
  $('call-camera-status').textContent = ui.text(
    !callCamera.supported
      ? 'Unavailable'
      : (callCamera.error ?? (callCamera.enabled ? 'Ready' : 'Off')),
  );
  const { color: savedColor = CAMERA_BACKGROUND_COLOR, imageRevision = null } = callCamera.background ?? {};
  const color = cameraBackgroundDraft?.color ?? savedColor;
  const hasImage = cameraBackgroundDraft ? Boolean(cameraBackgroundDraft.image) : imageRevision !== null;
  const editable = callCamera.supported && skillEnabled && !cameraBackgroundBusy;
  $('call-camera-background').hidden = !callCamera.supported;
  $('call-camera-color').value = color;
  $('call-camera-color').disabled = !editable;
  $('call-camera-image-pick').disabled = !editable;
  $('call-camera-image-remove').hidden = !hasImage;
  $('call-camera-image-remove').disabled = !editable;
  $('call-camera-background-reset').disabled =
    !editable || (!hasImage && color === CAMERA_BACKGROUND_COLOR);
  $('call-camera-preview-panel').hidden = !callCamera.supported;
  syncCameraPreview();
  void drawCameraBackgroundDraft();
}

$('call-camera-enabled').onchange = async (event) => {
  cameraRequest = event.target.checked;
  showCallCamera();
  try {
    callCamera = await raw.callCamera(cameraRequest);
  } catch (error) {
    notice(error.message);
  } finally {
    cameraRequest = undefined;
    showCallCamera();
  }
};

function stageCameraBackground(draft) {
  const { color = CAMERA_BACKGROUND_COLOR, imageRevision } = callCamera.background ?? {};
  cameraBackgroundDraft = !imageRevision && draft.color === color ? undefined : draft;
  cameraBackgroundVersion++;
  if (!cameraBackgroundDraft) cameraPreview.width = CAMERA_WIDTH;
  showCallCamera();
  settingsChanged();
}

async function stageCameraImage(file) {
  if (cameraBackgroundBusy) return;
  cameraBackgroundBusy = true;
  showCallCamera();
  try {
    const color = cameraBackgroundDraft?.color ?? callCamera.background?.color ?? CAMERA_BACKGROUND_COLOR;
    stageCameraBackground({ color, image: await cameraBackgroundPng(file) });
  } catch (error) {
    notice(error.message);
  } finally {
    cameraBackgroundBusy = false;
    showCallCamera();
  }
}

async function cameraBackgroundPng(file) {
  const invalid = 'Choose a valid PNG or JPEG image up to 12 MB.';
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 12 * 1024 * 1024)
    throw new Error(invalid);
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = CAMERA_WIDTH;
    canvas.height = CAMERA_HEIGHT;
    const scale = Math.max(CAMERA_WIDTH / bitmap.width, CAMERA_HEIGHT / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    canvas
      .getContext('2d')
      .drawImage(bitmap, (CAMERA_WIDTH - width) / 2, (CAMERA_HEIGHT - height) / 2, width, height);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return new Uint8Array(await png.arrayBuffer());
  } catch {
    throw new Error(invalid);
  } finally {
    bitmap?.close();
  }
}

$('call-camera-color').oninput = (event) => {
  stageCameraBackground({ color: event.target.value });
};
$('call-camera-image-pick').onclick = () => $('call-camera-image-file').click();
$('call-camera-image-file').onchange = (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) void stageCameraImage(file);
};
$('call-camera-image-remove').onclick = () =>
  stageCameraBackground({ color: callCamera.background.color });
$('call-camera-background-reset').onclick = () =>
  stageCameraBackground({ color: CAMERA_BACKGROUND_COLOR });

let callAudio = {},
  callOutputs = [],
  callAudioBusy = false,
  callSetup = { phase: 'idle' },
  callSetupBusy = false;
let callVolumeDraft = null;
function showCallVolume() {
  const value = callVolumeDraft ?? callAudio.callVoiceVolume ?? CALL_VOICE_VOLUME_DEFAULT;
  $('call-voice-volume').value = String(value);
  $('call-voice-volume-value').textContent = `${value}%`;
}
async function saveCallVolume() {
  callAudio = await raw.callAudioCommand({ action: 'voice-volume', volume: callVolumeDraft });
  callVolumeDraft = null;
  showCallVolume();
}
$('call-voice-volume').oninput = (event) => {
  callVolumeDraft = Number(event.target.value);
  if (callVolumeDraft === (callAudio.callVoiceVolume ?? CALL_VOICE_VOLUME_DEFAULT))
    callVolumeDraft = null;
  showCallVolume();
};
function showCallSetup() {
  const skill = 'capri.voice-calls';
  const enabled = skillState[skill]?.enabled === true;
  const ready = callAudio.callOutputReady === true && callAudio.mixingMic === true;
  const pending = pendingSkills.has(skill) || callAudioBusy || callSetupBusy || callSetup.busy === true;
  const phase = ready ? 'ready' : callSetup.phase === 'ready' ? 'idle' : callSetup.phase;
  const missing = phase === 'missing';
  const statuses = {
    idle: 'Set up once, then choose the virtual microphone in your call app.',
    checking: 'Looking for a virtual audio cable…',
    missing: 'A virtual audio cable is needed. Install VB-CABLE to continue.',
    downloading: 'Downloading the official VB-CABLE driver…',
    connecting: 'Connecting your microphone and Capri’s voice…',
    installing: 'Installing VB-CABLE. Approve the Windows permission request if it appears.',
    reboot: 'Restart Windows to finish installing VB-CABLE, then click Set up automatically.',
    ready: 'Connected. Your microphone and Capri can now share the call.',
    error: 'Setup could not finish. You can try again.',
  };
  $('call-setup-status').textContent =
    callAudio.supported && !enabled
      ? `${ui.text('Voice calls')} · ${ui.text('Off')}`
      : ui.text(
          !callAudio.supported
            ? 'Call audio is available on Windows.'
            : phase === 'error' && callSetup.error
              ? callSetup.error
              : (statuses[phase] ?? statuses.idle),
        );
  $('call-setup-status').dataset.phase = phase;
  if (enabled && callSetup.defaultsWarning)
    $('call-setup-status').textContent +=
      ' ' +
      ui.text(
        'Check Windows sound settings: keep your usual microphone and speakers as the defaults.',
      );
  else if (ready && callSetup.restartRecommended)
    $('call-setup-status').textContent +=
      ' ' + ui.text('VB-Audio recommends restarting Windows after driver installation.');
  $('call-setup-status').setAttribute('aria-busy', String(pending));
  $('call-setup-connect').hidden = ready;
  $('call-setup-connect').textContent = ui.text(missing ? 'Check again' : 'Set up automatically');
  $('call-setup-connect').disabled = !callAudio.supported || !enabled || pending;
  $('call-setup-install-options').hidden = !missing || !enabled;
  $('call-setup-consent').disabled = pending;
  $('call-setup-install').disabled =
    !callAudio.supported || !enabled || pending || !$('call-setup-consent').checked;
  $('call-setup-website').disabled = pending;
  $('call-setup-license').disabled = pending;
  const inputLabel = ready || phase === 'connecting' ? callSetup.cable?.inputLabel : '';
  $('call-setup-recording').hidden = !inputLabel;
  $('call-setup-recording-name').textContent = inputLabel || '';
  $('call-audio-panel').dataset.setupBusy = String(pending);
}
async function runCallSetup(action) {
  if (callSetupBusy || callAudioBusy || (callSetup.busy && action !== 'state')) return;
  if (action === 'install' && !$('call-setup-consent').checked) return;
  callSetupBusy = true;
  showCallAudio();
  try {
    const state = await raw.callAudioSetup(action);
    if (state) callSetup = state;
    if (action !== 'website' && action !== 'license') {
      callAudio = await raw.callAudioCommand({ action: 'state' });
      if (callAudio.supported) callOutputs = await raw.callAudioDevices();
    }
  } catch (error) {
    const message = error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
    callSetup = { ...callSetup, phase: 'error', busy: false, error: message };
    notice(message);
  } finally {
    callSetupBusy = false;
    showCallAudio();
  }
}
function showCallAudio() {
  const supported = callAudio.supported === true;
  const pending = callAudioBusy || callSetupBusy || callSetup.busy === true;
  $('call-voice-volume').disabled = !supported || pending;
  showCallVolume();
  const select = $('call-output-device');
  const preferred = callAudio.preferredDeviceId ?? '';
  const selected =
    callAudio.deviceId ||
    (select.dataset.preferredDevice === preferred ? select.value || preferred : preferred);
  select.dataset.preferredDevice = preferred;
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = ui.text('Choose a call output device…');
  select.replaceChildren(placeholder);
  for (const { deviceId, label } of callOutputs) {
    const option = document.createElement('option');
    option.value = deviceId;
    option.textContent = label;
    option.dataset.untranslated = '';
    select.append(option);
  }
  select.value = callOutputs.some(({ deviceId }) => deviceId === selected) ? selected : '';
  select.disabled = !supported || pending || callAudio.callOutputReady;
  $('call-system-enable').hidden = Boolean(
    callAudio.systemAudioActive || callAudio.systemAudioPending,
  );
  $('call-system-enable').disabled = !supported || pending || !callAudio.micListening;
  $('call-system-wake').disabled = !supported || pending || callAudio.systemAudioActive;
  if (callAudio.systemAudioActive) $('call-system-wake').checked = callAudio.systemAudioWake;
  $('call-system-stop').hidden = !callAudio.systemAudioActive && !callAudio.systemAudioPending;
  $('call-output-refresh').disabled = !supported || pending;
  $('call-output-enable').hidden = Boolean(callAudio.callOutputReady);
  const shareMic = $('call-output-mix-mic');
  const shareReplies = $('call-output-share-replies');
  const allowModel = $('call-output-allow-model');
  shareReplies.checked = callAudio.shareReplies === true;
  shareReplies.disabled = !supported || pending || !callAudio.callOutputReady;
  allowModel.checked = callAudio.allowModel === true;
  allowModel.disabled = !supported || pending;
  shareMic.disabled = !supported || pending || callAudio.callOutputReady;
  if (callAudio.callOutputReady) shareMic.checked = callAudio.mixingMic;
  $('call-output-enable').disabled = !supported || pending || !select.value;
  $('call-output-disable').hidden = !callAudio.callOutputReady;
  $('call-output-disable').disabled = pending;
  $('call-system-stop').disabled = pending;
  $('call-system-status').textContent = ui.text(
    !supported
      ? 'Call audio is available on Windows.'
      : callAudio.systemAudioPending
        ? 'Connecting system audio…'
        : callAudio.systemAudioActive
          ? 'Listening to mic and system audio'
          : callAudio.micListening
            ? 'System audio is off.'
            : 'Turn on Capri’s microphone first.',
  );
  $('call-output-status').textContent = ui.text(
    callAudio.callOutputReady
      ? callAudio.mixingMic
        ? 'Your microphone is live in the call.'
        : 'Call output is ready.'
      : 'Call output is off.',
  );
  showCallSetup();
}
async function runCallAudio(action, selection) {
  if (callAudioBusy || callSetupBusy || callSetup.busy) return;
  callAudioBusy = true;
  showCallAudio();
  try {
    if (action === 'refresh') callOutputs = await raw.callAudioDevices();
    else {
      callAudio = await raw.callAudioCommand({
        action,
        ...(action === 'output-on' && { deviceId: selection }),
        ...(['allow-model', 'share-replies'].includes(action) && { enabled: selection }),
        ...(action === 'system-on' && { wakeFromSystem: $('call-system-wake').checked }),
        ...(action === 'output-on' && { mixMic: $('call-output-mix-mic').checked }),
      });
      if (action === 'state' && callAudio.supported) {
        callOutputs = await raw.callAudioDevices();
        if (raw.callAudioSetup) callSetup = await raw.callAudioSetup('state');
      }
    }
  } catch (error) {
    notice(error.message);
  } finally {
    callAudioBusy = false;
    showCallAudio();
  }
}
$('call-setup-connect').onclick = () => runCallSetup('connect');
$('call-setup-install').onclick = () => runCallSetup('install');
$('call-setup-consent').onchange = showCallSetup;
$('call-setup-website').onclick = () => runCallSetup('website');
$('call-setup-license').onclick = () => runCallSetup('license');
$('call-system-enable').onclick = () => runCallAudio('system-on');
$('call-system-stop').onclick = () => runCallAudio('system-off');
$('call-output-refresh').onclick = () => runCallAudio('refresh');
$('call-output-enable').onclick = () => runCallAudio('output-on', $('call-output-device').value);
$('call-output-disable').onclick = () => runCallAudio('output-off');
$('call-output-device').onchange = showCallAudio;
$('call-output-mix-mic').onchange = showCallAudio;
$('call-output-share-replies').onchange = (event) =>
  runCallAudio('share-replies', event.target.checked);
$('call-output-allow-model').onchange = (event) =>
  runCallAudio('allow-model', event.target.checked);
for (const button of general.querySelectorAll(
  '[data-window-action]:not([data-window-action="focus-mode"])',
))
  button.onclick = () =>
    raw.windowAction(button.dataset.windowAction).catch((e) => notice(e.message));
const focusButton = general.querySelector('[data-window-action="focus-mode"]');
$('general-reset-settings').onclick = async () => {
  if (resettingSettings || applyingDraft || busy) return;
  resettingSettings = true;
  $('settings-forms').inert = true;
  settingsGuide.close({ restoreFocus: false });
  clearTimeout(previewTimer);
  syncDraftActions();
  let reset = false;
  try {
    await Promise.allSettled([...writes, previewTail, ...sectionLoads.values()]);
    const value = await raw.resetSettings();
    if (!value) return;
    reset = true;
    applyReset(value);
    notice('Default settings restored.');
  } catch (error) {
    notice(error.message);
  } finally {
    resettingSettings = false;
    $('settings-forms').inert = false;
    syncDraftActions();
    $('general-reset-settings').focus({ preventScroll: true });
    if (reset) lastPreview = undefined;
    void queuePreview(true).catch((error) => notice(error.message));
  }
};
function showGeneralToggle(button, active) {
  button.setAttribute('aria-pressed', String(Boolean(active)));
  button.setAttribute('aria-checked', String(Boolean(active)));
}
for (const [button, apply] of [[focusButton, (value) => raw.windowAction('focus-mode', value)]]) {
  button.onclick = async () => {
    button.disabled = true;
    try {
      await apply(button.getAttribute('aria-pressed') !== 'true');
    } catch (error) {
      notice(error.message);
    } finally {
      button.disabled = false;
    }
  };
}
const windowToggles = [
  { id: 'general-on-top', action: 'always-on-top', event: 'window.always-on-top' },
  { id: 'general-portrait', action: 'portrait', event: 'window.portrait' },
];
for (const setting of windowToggles) {
  const button = $(setting.id);
  const read = () => button.getAttribute('aria-pressed') === 'true';
  button.onclick = () => showGeneralToggle(button, !read());
  addDraft(
    'general',
    setting.id,
    read,
    async () => {
      const value = read();
      await raw.windowAction(setting.action, value);
      setting.saved = value;
    },
    () => showGeneralToggle(button, setting.saved),
    () => ({ [setting.action === 'portrait' ? 'portrait' : 'alwaysOnTop']: read() }),
  );
}
const loginStartupButton = $('general-login-startup');
const loginStartupId = loginStartupButton.id;
const loginStartupApproval = $('general-login-startup-approval');
let savedLoginStartup = false;
const readLoginStartup = () => loginStartupButton.getAttribute('aria-checked') === 'true';
function showLoginStartup(value, force = false) {
  $('general-login-startup-row').hidden = value?.available !== true;
  loginStartupApproval.hidden = !value?.requiresApproval;
  if (value?.requiresApproval)
    loginStartupButton.setAttribute('aria-describedby', loginStartupApproval.id);
  else loginStartupButton.removeAttribute('aria-describedby');
  savedLoginStartup = value?.enabled === true;
  if (force || !dirty.has(loginStartupId)) {
    showGeneralToggle(loginStartupButton, savedLoginStartup);
    captureDrafts(loginStartupId);
  }
}
loginStartupButton.onclick = () => showGeneralToggle(loginStartupButton, !readLoginStartup());
addDraft(
  'general',
  loginStartupId,
  readLoginStartup,
  async () => {
    try {
      showLoginStartup(await raw.loginStartup(readLoginStartup()), true);
    } catch {
      throw new Error('Could not change startup settings.');
    }
  },
  () => showGeneralToggle(loginStartupButton, savedLoginStartup),
);
window.addEventListener('focus', () => {
  void raw.loginStartup().then((value) => showLoginStartup(value)).catch(() => {});
});
for (const id of ['dimming-enabled', 'dimming-level', 'dimming-softness'])
  $(id).oninput = () => dimming(dimmingDraft());
$('settings-portrait-zoom').oninput = () => {
  $('settings-portrait-zoom-value').textContent = $('settings-portrait-zoom').value + '%';
};
function dimmingDraft() {
  return {
    enabled: $('dimming-enabled').checked,
    level: Number($('dimming-level').value),
    softness: Number($('dimming-softness').value),
  };
}
const companionPanelId = companion.panel.id;
const companionDiscard = () => companion.show(deferred.get(companionPanelId) ?? companion.value);
const companionDraft = addDraft(
  'appearance',
  companionPanelId,
  () => JSON.stringify(companion.readSettings()),
  () => companion.save(false),
  companionDiscard,
  () => ({ companion: companion.readSettings() }),
);
companion.beforePreview = () => queuePreview(true);
addDraft(
  'personality',
  'personality-text',
  () => companion.get('personality-text').value,
  () => companion.savePersonality(),
  () => {
    companion.get('personality-text').value = companion.savedPersonality ?? '';
  },
  () => ({ personality: companion.get('personality-text').value }),
);
addDraft(
  'personality',
  'communication-style',
  () => companion.get('communication-style').value,
  () => companion.saveCommunicationStyle(),
  () => {
    companion.get('communication-style').value = companion.communicationStyle ?? 'neutral';
  },
  () => ({ style: companion.get('communication-style').value }),
);
addDraft(
  'window',
  'dimming-panel',
  () => JSON.stringify(dimmingDraft()),
  async () => {
    dimming(await raw.setDimming(dimmingDraft()));
  },
  () => dimming(latest.dimming),
  () => ({ dimming: dimmingDraft() }),
);
addDraft(
  'appearance',
  'avatar-layout',
  () => $('settings-portrait-zoom').value,
  async () => {
    latest.avatarLayout = await raw.setAvatarLayout({
      ...latest.avatarLayout,
      zoom: Number($('settings-portrait-zoom').value) / 100,
    });
    showAvatarLayout(latest.avatarLayout);
  },
  () => showAvatarLayout(latest.avatarLayout),
  () => ({ zoom: Number($('settings-portrait-zoom').value) / 100 }),
);
for (const [section, controller, apply, fields, preview] of [
  [
    'microphone',
    speech,
    () => speech.save(),
    () => JSON.stringify(speech.draft()),
    () => {
      const { trailingSilenceSeconds, microphoneGain } = speech.draft();
      return { speechPause: trailingSilenceSeconds, microphoneGain };
    },
  ],
  [
    'languages',
    language,
    () => language.apply(),
    () => JSON.stringify(language.draft()),
    () => {
      const draft = language.draft();
      try {
        return { interface: draft.interface, languages: validateLanguages(draft) };
      } catch {
        return { interface: draft.interface };
      }
    },
  ],
  [
    'initiative',
    initiative,
    () => initiative.save(),
    () => JSON.stringify(initiative.draft()),
    () => ({ initiative: initiative.draft() }),
  ],
  ['discord', discord, () => discord.save(), () => fieldsValue([discord.panel])],
])
  addDraft(
    section,
    controller.panel.id,
    fields,
    apply,
    async () => {
      const value = deferred.get(controller.panel.id) ?? controller.value;
      if (controller === language) await prepareInterfaceLocale(value.interface);
      controller.show(value);
    },
    preview,
  );
addDraft(
  'microphone',
  'microphone-device',
  () => microphoneDevice.value,
  async () => {
    const value = await raw.setMicrophoneDevice(microphoneDevice.value);
    savedMicrophoneDevice = value.deviceId ?? '';
    microphoneDevice.value = savedMicrophoneDevice;
  },
  () => {
    microphoneDevice.value = savedMicrophoneDevice;
  },
  () => ({ microphone: microphoneDevice.value }),
);
addDraft(
  'voice',
  effects.panel.id,
  () => JSON.stringify(effects.settings),
  () => effects.commit(),
  () => effects.show(deferred.get(effects.panel.id) ?? effects.savedSettings),
  () => ({ voiceEffects: effects.settings }),
);
addDraft(
  'voice',
  replayCard.id,
  () => replayCount.value,
  async () => {
    if (!replayCount.value || !replayCount.reportValidity()) return false;
    showReplayCache(await api.setVoiceReplayCache(replayCount.valueAsNumber));
  },
  () => showReplayCache(latest.voice.replyCacheSize),
);
addDraft(
  'voice',
  deliveryCard.id,
  () => deliveryMode.value,
  async () => showVoiceDelivery(await api.setVoiceDelivery(deliveryMode.value)),
  () => showVoiceDelivery(latest.voice.breezeDeliveryMode),
  () => ({ voiceDelivery: deliveryMode.value }),
);
addDraft(
  'calls',
  'call-voice-volume',
  () => callVolumeDraft,
  saveCallVolume,
  () => {
    callVolumeDraft = null;
    showCallVolume();
  },
  () => ({ callVoiceVolume: callVolumeDraft }),
);
addDraft(
  'calls',
  'call-camera-background',
  () => cameraBackgroundDraft ? cameraBackgroundVersion : null,
  async () => {
    callCamera = await raw.setCallCameraBackground(cameraBackgroundDraft);
    cameraBackgroundDraft = undefined;
    showCallCamera();
  },
  () => {
    cameraBackgroundDraft = undefined;
    cameraPreview.width = CAMERA_WIDTH;
    showCallCamera();
  },
);
addDraft(
  'chess',
  chess.panel.id,
  () => JSON.stringify(chess.draft()),
  () => chess.applyDraft(),
  () => chess.discardDraft(),
);
addDraft(
  'voice',
  voiceApi.panel.id,
  () => JSON.stringify(voiceApi.draftState()),
  () => voiceApi.applyDraft(),
  () => voiceApi.discardDraft(),
);
addDraft(
  'clipping',
  clipping.panel.id,
  () => JSON.stringify(clipping.draft()),
  () => clipping.applyDraft(),
  () => clipping.discardDraft(),
);
addDraft(
  'telegram',
  telegram.panel.id,
  () => JSON.stringify(telegram.draftState()),
  () => telegram.applyDraft(),
  () => telegram.discardDraft(),
);
addDraft(
  'audio',
  audioRouting.panel.id,
  () => JSON.stringify(audioRouting.draft()),
  () => audioRouting.applyDraft(),
  () => audioRouting.discardDraft(),
  () => {
    const { routes, voiceVolume, interfaceVolume } = audioRouting.draft();
    return {
      ...(routes.microphone !== undefined && { microphone: routes.microphone }),
      ...(routes.speaker !== undefined && { speaker: routes.speaker }),
      ...(voiceVolume !== undefined && { voiceVolume }),
      ...(interfaceVolume !== undefined && { interfaceVolume }),
    };
  },
);
addDraft(
  'models',
  'model-idle-policy',
  () => JSON.stringify(models.idleDraft()),
  () => models.applyIdleDraft(),
  () => models.discardIdleDraft(),
);
addDraft(
  'models',
  'model-restart',
  () => JSON.stringify(models.restartDraft()),
  () => raw.applyModelSettings(models.restartDraft()),
  () => models.discardRestartDraft(),
);
const updatesDraft = addDraft(
  'updates',
  updates.panel.id,
  () => JSON.stringify(updates.settings()),
  () => updates.saveSettings(),
  () => updates.show(updates.value, { resetSettings: true }),
);
addDraft(
  'music',
  music.panel.id,
  () => JSON.stringify(music.draft()),
  () => music.save(),
  () => music.show(deferred.get(music.panel.id) ?? music.value),
  () => ({ musicListening: music.draft() }),
);
const computerAppearance = applications.appearance;
addDraft(
  'computer',
  'computer-access-panel',
  () => JSON.stringify(computerAppearance.draft()),
  () => computerAppearance.save(),
  () => computerAppearance.open(),
  () => ({ computerAppearance: computerAppearance.draft() }),
);
for (const id of [
  'companion-save',
  'personality-save',
  'speech-apply',
  'language-apply',
  'initiative-apply',
  'discord-save',
])
  $(id).hidden = true;
const screenInterval = $('screen-watch-interval');
const screenDuration = $('screen-watch-duration');
const screenOptions = (value) => ({
  interval: value.intervalMs / 1000,
  duration: value.durationMs / 60000,
});
function showScreenOptions(value) {
  const { interval, duration } = screenOptions(value);
  screenInterval.value = interval;
  screenDuration.value = duration;
}
addDraft(
  'screen',
  'screen-panel',
  () => JSON.stringify([screenInterval.value, screenDuration.value]),
  async () => {
    if (
      !screenInterval.reportValidity() ||
      !screenDuration.reportValidity() ||
      !screenInterval.value ||
      !screenDuration.value
    ) {
      notice('Enter a valid screen observation interval and duration.');
      return false;
    }
    latest.screenSettings = await raw.setScreenSettings({
      intervalMs: Number(screenInterval.value) * 1000,
      durationMs: Number(screenDuration.value) * 60000,
    });
    showScreenOptions(latest.screenSettings);
    await screenCommand({ action: 'state', ...screenOptions(latest.screenSettings) });
    return true;
  },
  () => showScreenOptions(latest.screenSettings),
);
const screenCommand = (command) =>
  raw
    .screenFormCommand(command)
    .then(showScreen)
    .catch((e) => notice(e.message));
$('screen-watch-unlock').onclick = () => screenCommand({ action: 'stop' });
for (const [id, action] of [
  ['screen-refresh', 'refresh'],
  ['screen-capture', 'capture'],
  ['screen-ask', 'ask'],
  ['screen-watch-start', 'start'],
  ['screen-watch-stop', 'stop'],
])
  $(id).onclick = () => {
    if (
      action === 'start' &&
      (!screenInterval.reportValidity() || !screenDuration.reportValidity())
    )
      return;
    return screenCommand({
      action,
      sourceId: $('screen-source').value,
      interval: Number(screenInterval.value),
      duration: Number(screenDuration.value),
      question: $('screen-question').value,
    });
  };
$('screen-source').onchange = () =>
  screenCommand({ action: 'select', sourceId: $('screen-source').value });
let screenState;
function refreshScreenText() {
  if (!screenState) return;
  const options = $('screen-source').options;
  for (const [i, { kind, label }] of screenState.sources.entries())
    options[i].textContent = screenSourceLabel(ui, kind, label);
  $('screen-watch-status').textContent = screenObservationText(ui, screenState.status);
  $('screen-watch-status').dataset.severity = screenState.status.warning || screenState.status.blocked ? 'warning' : '';
}
let appliedSettingsLocale = ui.language;
function applyLanguage(locale) {
  // LanguagePanel.show may translate the document before the other panels refresh.
  const changed = appliedSettingsLocale !== locale;
  ui.apply(locale);
  appliedSettingsLocale = ui.language;
  // The report form loads on first visit, using the locale active at that time.
  if (changed) companion.reportSelection?.refresh();
  mobile.render();
  clipping.render();
  applications.realtime.render();
  showMemoryReadiness(latest.coreCapabilities);
  settingsGuide.refresh();
  audioRouting.render();
  if (changed) {
    speech.renderValue();
    asrModels.render();
  }
  if (changed) {
    avatarGallery?.translate();
    charactersPanel?.translate();
    resourceMonitor?.render();
    refreshDimmingSoftness();
    companion.showAvatarSize('avatar-size');
    companion.showAvatarSize('johnny-desktop-size');
    companion.holidayControls();
    companion.lexicon.refreshLocale();
  }
  voiceApi.examples();
  voiceApi.sync();
  inference.refreshExamples();
  developer?.render();
  companion.savedMemory.render();
  if (changed) language.refreshLocale();
  models.setConversationLanguage(language.draft().conversation);
  for (const option of microphoneDevice.querySelectorAll('[data-ui-key]'))
    option.textContent = ui.text(option.dataset.uiKey, {
      device: option.dataset.deviceName ?? '',
    });
  refreshScreenText();
}
function showScreen(value) {
  if (!value) return;
  const previousWarning = screenState?.warning;
  screenState = value;
  if (value.error) notice(value.error);
  if (value.warning && value.warning !== previousWarning) notice(value.warning);
  const select = $('screen-source');
  select.replaceChildren();
  for (const item of value.sources) {
    const o = document.createElement('option');
    o.value = item.id;
    o.disabled = !item.id;
    select.append(o);
  }
  select.value = value.sourceId;
  refreshScreenText();
  for (const id of [
    'screen-watch-interval',
    'screen-watch-duration',
    'screen-source',
    'screen-refresh',
  ])
    $(id).disabled = value.active;
  $('screen-watch-locked').hidden = !value.active;
  $('screen-watch-start').disabled = value.active || !value.ready || !value.sourceId;
  $('screen-watch-stop').disabled = !value.active;
  $('screen-capture').disabled = value.active || !value.sourceId;
  $('screen-ask').disabled = !value.ready || value.busy || !value.canAsk;
  const image = $('screen-preview');
  image.hidden = !value.png;
  if (value.png) image.src = value.png;
  else image.removeAttribute('src');
}
const helpCaption = 'label, h2, h3';
const helpText = (element) => element.textContent.replace(/\s+/gu, ' ').trim();

function helpAnchor(description) {
  if (description.dataset.helpFor) return $(description.dataset.helpFor);
  for (
    let sibling = description.previousElementSibling;
    sibling;
    sibling = sibling.previousElementSibling
  ) {
    if (sibling.matches(helpCaption)) return sibling;
    if (sibling.matches('summary'))
      return description.nextElementSibling?.matches('label')
        ? description.nextElementSibling
        : null;
    if (sibling.labels?.[0]) return sibling.labels[0];
  }
  const previous = description.parentElement.previousElementSibling;
  if (previous?.matches(helpCaption)) return previous;
  return previous?.matches('.settings-heading') ? previous.querySelector('h2, h3') : null;
}

const guideDescriptions = [
  ...document.querySelectorAll(
    '.preferences-panel p.settings-help, #call-audio-panel .settings-card > p:not([id])',
  ),
].flatMap((description) => {
  if (description.matches('[role], [data-inline-help]') || helpText(description).length <= 130)
    return [];
  const anchor = helpAnchor(description);
  return anchor ? [{ description, anchor }] : [];
});
const navigation = $('settings-navigation');
const search = $('settings-search');
const results = $('settings-search-items');
const svgNamespace = 'http://www.w3.org/2000/svg';
const betaSections = new Set(['audio', 'api']);
const newSkillSections = new Set(['computer', 'telegram', 'mobile', 'clipping']);
function createBadge(label, className) {
  const badge = document.createElement('small');
  badge.className = className;
  badge.dataset.untranslated = '';
  badge.textContent = label;
  return badge;
}
function appendBetaBadge(element) {
  element.append(' ', createBadge('BETA', 'beta-badge'));
}
for (const [section, , panel] of SETTINGS_SECTIONS)
  if (betaSections.has(section)) appendBetaBadge($(panel).querySelector('h2'));
for (const selector of [
  '#companion-conversation-mode-label',
  '#wild-close-ai-tabs-label',
  '#wild-desktop-pranks-label',
])
  appendBetaBadge(document.querySelector(selector));
const skillHeader = document.createElement('section');
skillHeader.className = 'skill-settings-header';
skillHeader.hidden = true;
skillHeader.innerHTML = `
  <h2><span id="skill-settings-title"></span> <small id="skill-settings-new" class="new-badge" data-untranslated hidden>NEW</small>
    <button id="telegram-author" type="button" role="link" dir="ltr" data-untranslated title="GitHub · Numillyash" hidden>by Numylliash</button>
  </h2>
  <p id="skill-settings-description"></p>
  <div class="settings-card">
    <label class="skill-display-control"><input id="skill-show-button" type="checkbox" role="switch"><span>Show button in Capri’s toolbar</span></label>
    <label class="skill-display-control" id="skill-composer-control"><input id="skill-show-composer" type="checkbox" role="switch"><span>Show button in the message bar</span></label>
  </div>`;
const telegramAuthor = skillHeader.querySelector('#telegram-author');
telegramAuthor.onclick = () => api.communityLink('credits:Numillyash').catch((error) => notice(error.message));
const pendingSkills = new Map();
let skillState = {};
const skillPatches = () => [...pendingSkills].map(([id, patch]) => ({ id, ...patch }));
addDraft(
  'general',
  'skill-options',
  () => JSON.stringify(skillPatches()),
  async () => {
    for (const patch of skillPatches()) {
      skillState = await raw.setSkill(patch);
      pendingSkills.delete(patch.id);
    }
    showSkillSettings();
  },
  () => {
    pendingSkills.clear();
    showSkillSettings();
  },
  () => ({ skillOptions: skillPatches() }),
);
function skillGlyph(icon) {
  const glyph = document.createElementNS(svgNamespace, 'svg');
  const path = document.createElementNS(svgNamespace, 'path');
  glyph.setAttribute('viewBox', '0 0 20 20');
  glyph.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', icon);
  glyph.append(path);
  return glyph;
}
function showSkillSettings() {
  mobile.setEnabled(skillState['capri.mobile']?.enabled === true);
  clipping.setEnabled(skillState['capri.clipping']?.enabled === true);
  showCallCamera();
  showCallSetup();
  const skill = SKILL_BY_SECTION[current];
  skillHeader.hidden = !skill;
  telegramAuthor.hidden = skill?.id !== 'capri.telegram';
  if (skill) {
    const supported = skillState[skill.id]?.supported !== false;
    $('skill-settings-title').textContent = ui.text(skill.name);
    $('skill-settings-new').hidden = !newSkillSections.has(skill.section);
    $('skill-settings-description').textContent = ui.text(
      supported ? skill.description : 'This skill is available on Windows.',
    );
    if (skill === youtubeMusicSkill) showYouTubeMusicSettings();
    $('skill-show-button').checked =
      pendingSkills.get(skill.id)?.showButton ??
      skillState[skill.id]?.showButton ??
      skill.showButton;
    $('skill-show-button').disabled = !supported;
    $('skill-show-button').closest('.settings-card').hidden = skill.id === 'capri.telegram';
    $('skill-composer-control').hidden = !Object.hasOwn(COMPOSER_SKILLS, skill.id);
    $('skill-show-composer').checked =
      (pendingSkills.get(skill.id)?.showComposer ?? skillState[skill.id]?.showComposer) !== false;
    $('skill-show-composer').disabled = !supported;
    if (skill.id === 'capri.reasoning') {
      $('reasoning-effort').value =
        pendingSkills.get(skill.id)?.effort ?? skillState[skill.id]?.effort ?? 'medium';
      $('reasoning-effort').disabled = !supported;
    }
    if (skill.id === 'capri.calculator') {
      $('calculator-show-window').checked =
        (pendingSkills.get(skill.id)?.showWindow ?? skillState[skill.id]?.showWindow) === true;
      $('calculator-show-window').disabled = !supported;
    }
    if (skill.id === 'capri.owner-memory') {
      $('memory-automatic').checked =
        (pendingSkills.get(skill.id)?.automatic ?? skillState[skill.id]?.automatic) === true;
      $('memory-automatic').disabled = !supported;
    }
    if (skill.id === 'capri.web-search') {
      const options = pendingSkills.get(skill.id)?.search ?? skillState[skill.id]?.search;
      if (
        options &&
        webSearchOptions.dataset.baseline !== JSON.stringify(options)
      ) {
        $('web-search-engine').value = options.engine;
        $('web-search-sort').value = options.sort;
        $('web-search-domains').value = options.domains;
        $('web-search-exclude').checked = options.exclude;
        webSearchOptions.dataset.baseline = JSON.stringify(options);
      }
    }
  }
  for (const { tabs } of navGroups)
    for (const { skill: item, toggle, button } of tabs) {
      if (!toggle) continue;
      const supported = skillState[item.id]?.supported !== false;
      toggle.checked =
        supported && (pendingSkills.get(item.id)?.enabled ?? skillState[item.id]?.enabled) === true;
      toggle.disabled = !supported;
      button.disabled = !supported;
      if (!supported) button.title = ui.text('This skill is available on Windows.');
      toggle.setAttribute('aria-label', ui.text(item.name));
    }
}
function changeSkill(skill, change) {
  if (applyingDraft || resettingSettings) {
    showSkillSettings();
    return;
  }
  const patch = { ...pendingSkills.get(skill.id), ...change };
  for (const [key, value] of Object.entries(patch))
    if (JSON.stringify(value) === JSON.stringify(skillState[skill.id]?.[key])) delete patch[key];
  if (Object.keys(patch).length) pendingSkills.set(skill.id, patch);
  else pendingSkills.delete(skill.id);
  showSkillSettings();
  settingsChanged();
}
for (const [id, key] of [
  ['skill-show-button', 'showButton'],
  ['skill-show-composer', 'showComposer'],
])
  skillHeader.querySelector('#' + id).onchange = ({ currentTarget }) => {
    const skill = SKILL_BY_SECTION[current];
    if (skill) void changeSkill(skill, { [key]: currentTarget.checked });
  };
const settingsGuide = new SettingsGuide({
  ui,
  activeSection: () => current,
  available: () =>
    !busy &&
    !applyingDraft &&
    !resettingSettings &&
    !document.body.hasAttribute('data-settings-loading') &&
    !document.querySelector('dialog[open]:not(.settings-guide)'),
  revealable: (element) =>
    element === localVoicePanel || element === voiceApi.panel || element.id === 'api-form',
  reveal: (element) => {
    if (element.id === 'api-form') {
      inference.setFormOpen(true);
      return { key: 'api-form', restore: () => inference.setFormOpen(false) };
    }
    const previous = localVoicePanel.hidden ? 'api' : 'local';
    showVoiceSource(element === localVoicePanel ? 'local' : 'api');
    return { key: 'voice-view', restore: () => showVoiceSource(previous) };
  },
  descriptions: (anchors) => {
    for (const { description, anchor } of guideDescriptions)
      if (anchors.has(anchor)) description.classList.add('settings-guide-copy');
  },
  onError: notice,
});
const navGroups = SETTINGS_GROUPS.map(({ id, labels, sections, icon }) => {
  const group = document.createElement('div');
  const heading = document.createElement('p');
  const title = document.createElement('span');
  const glyph = document.createElementNS(svgNamespace, 'svg');
  const path = document.createElementNS(svgNamespace, 'path');
  glyph.setAttribute('viewBox', '0 0 20 20');
  glyph.setAttribute('aria-hidden', 'true');
  glyph.setAttribute('focusable', 'false');
  path.setAttribute('d', icon);
  glyph.append(path);
  heading.append(glyph, title);
  group.dataset.settingsGroup = id;
  group.setAttribute('role', 'group');
  group.setAttribute('aria-labelledby', `settings-group-${id}`);
  heading.id = `settings-group-${id}`;
  group.append(heading);
  const tabs = sections.map(([section, label]) => {
    const button = document.createElement('button');
    const caption = document.createTextNode('');
    const captionContainer = document.createElement('span');
    captionContainer.append(caption);
    if (betaSections.has(section)) appendBetaBadge(captionContainer);
    const skill = SKILL_BY_SECTION[section];
    let toggle;
    button.type = 'button';
    button.dataset.section = section;
    button.onclick = () => navigateFromSidebar(section);
    if (skill) {
      const row = document.createElement('div');
      row.className = 'skill-navigation-row';
      button.append(skillGlyph(skill.icon));
      toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.setAttribute('role', 'switch');
      toggle.className = 'skill-toggle';
      toggle.dataset.skill = skill.id;
      toggle.onchange = () => void changeSkill(skill, { enabled: toggle.checked });
      row.append(button, toggle);
      group.append(row);
    } else group.append(button);
    button.append(captionContainer);
    if (newSkillSections.has(section)) button.append(createBadge('NEW', 'new-badge'));
    return { button, caption, section, label, skill, toggle };
  });
  return { group, title, labels, tabs };
});
models.bindIdleUnload(raw);
const searchIndex = indexSettings(
  SETTINGS_SECTIONS.map(([section, sectionLabel, panel]) => ({
    section,
    sectionLabel,
    description: SKILL_BY_SECTION[section]?.description,
    roots:
      panel !== companion.panel.id
        ? [$(panel), $(`${section}-template`)?.content, ...(companionSections.get(section) ?? [])].filter(Boolean)
        : (companionSections.get(section) ?? [
            companion.panel.querySelector(`[data-companion-tab="${section}"]`),
          ]),
  })),
);
function renderNavigation() {
  if (!navigation.firstElementChild) navigation.append(...navGroups.map(({ group }) => group));
  for (const { title, labels, tabs } of navGroups) {
    title.textContent = labels.map((label) => ui.text(label)).join(' · ');
    for (const { button, caption, section, label } of tabs) {
      caption.data = ui.text(label);
      if (SKILL_BY_SECTION[section])
        button.title = `${caption.data}\n${ui.text(SKILL_BY_SECTION[section].description)}`;
      if (current === section) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
  }
  showSkillSettings();
  const query = search.value.trim();
  navigation.hidden = Boolean(query);
  $('settings-search-results').hidden = !query;
  if (!query) searchHighlight?.classList.remove('setting-search-match');
  const matches = findSettings(searchIndex, query, ui).filter(
    ({ section, target }) =>
      skillState[SKILL_BY_SECTION[section]?.id]?.supported !== false &&
      companionSettingAvailable(target ?? null),
  );
  $('settings-search-empty').hidden = !query || matches.length > 0;
  $('settings-search-empty').textContent = ui.text('No matching settings');
  results.replaceChildren(
    ...matches.map((match) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.settingResult = match.target?.id ?? '';
      button.dataset.resultSection = match.section;
      button.textContent = match.displayName;
      if (match.target) {
        const tab = document.createElement('small');
        tab.textContent = ui.text(match.sectionLabel);
        button.append(tab);
      }
      button.onclick = () => navigateFromSidebar(match.section, match);
      return button;
    }),
  );
}

let searchHighlight, navigationRevision = 0;
function revealSearchMatch(match, panel) {
  const { target, label, heading, root } = match;
  if (!target?.isConnected) return;
  if (target.closest('#api-form')?.hidden) inference.setFormOpen(true);
  for (let node = target.parentElement; node && node !== panel; node = node.parentElement)
    if (node.matches('details')) node.open = true;
  const visible = (node) => node?.getClientRects().length;
  const anchor = [label, target, heading, root.querySelector('h2'), panel.querySelector('h2')].find(
    visible,
  );
  if (!anchor) return;
  searchHighlight?.classList.remove('setting-search-match');
  searchHighlight = anchor;
  anchor.classList.add('setting-search-match');
  anchor.scrollIntoView({ block: 'center', behavior: 'instant' });
  const focus = visible(target) && !target.matches(':disabled') ? target : anchor;
  if (focus.tabIndex < 0) focus.tabIndex = -1;
  focus.focus({ preventScroll: true });
}

const sectionLoaders = {
  characters: async () => {
    if (!charactersPanel) {
      const { CharactersPanel } = await import('./characters-panel.mjs');
      charactersPanel = new CharactersPanel($('characters-panel'), {
        ui,
        character3dEnabled: latest.character3dEnabled,
        character3dSoftware: latest.character3dSoftware,
        command: async (value) => {
          if (['activate', 'install', 'remove', 'repair'].includes(value.action)) {
            await Promise.allSettled([...writes]);
            if (syncDraftActions().length) throw new Error('Save or discard your changes first.');
          }
          return raw.characters(value);
        },
        confirm,
        openGallery: () => navigate('avatar-gallery'),
        openVoice: () => navigate('voice'),
      });
      charactersPanel.show(latest.characters);
      charactersPanel.setActive(current === 'characters' && settingsVisible);
    }
  },
  'avatar-gallery': async () => {
    if (!avatarGallery) {
      const { AvatarGallery } = await import('./avatar-gallery.mjs');
      avatarGallery = new AvatarGallery($('avatar-gallery-panel'), ui, {
        character3dEnabled: latest.character3dEnabled,
        character3dSoftware: latest.character3dSoftware,
      });
      avatarGallery.setArtKey(galleryArtKey);
      avatarGallery.load(
        latest.avatarGallery,
        latest.musicArtwork?.notes,
        latest.companion,
        latest.characters?.active?.characterId,
      );
      avatarGallery.setVisible(settingsVisible);
      avatarGallery.setActive(current === 'avatar-gallery');
    }
  },
  resources: async () => {
    if (!resourceMonitor) {
      const { ResourceMonitorPanel } = await import('./resource-monitor.mjs');
      resourceMonitor = new ResourceMonitorPanel($('resource-monitor-panel'), ui, api, navigate);
      resourceMonitor.setActive(current === 'resources' && settingsVisible);
    }
  },
  personality: async () => {
    if (companion.personalityReady && (dirty.has('personality-text') || dirty.has('communication-style')))
      return;
    if (!(await companion.loadPersonality())) return;
    captureDrafts('personality-text');
    captureDrafts('communication-style');
  },
  microphone: () => Promise.all([devices(), asrModels.refresh()]),
  voice: async () => {
    void spokenDevices.refresh();
    await Promise.all([voiceApi.open(), models.voices.refresh(language.draft().conversation)]);
    language.windowsVoiceBlock = language.characterId === 'capri' ? models.voices.value?.chatterboxInstallBlock : null;
  },
  models: () => models.refresh({ voice: false }),
  api: () => inference.open(),
  knowledge: () => knowledge.open({ privateMemory: false }),
  'private-memory': () => knowledge.privateMemory.open(),
  workflows: () => workflows.open(),
  coding: () => coding.open(),
  chess: () => chess.open(),
  'user-tools': () => userTools.open(),
  credits: async () => {
    if (credits) return;
    const { CreditsPanel } = await import('./credits-panel.mjs');
    const panel = $('credits-panel');
    panel.append($('credits-template').content);
    credits = new CreditsPanel({
      ui,
      panel,
      openProfile: (id) => api.communityLink(id).catch((error) => notice(error.message)),
    });
    credits.setVisible(settingsVisible);
  },
  developer: async () => {
    if (!developer) {
      const { DeveloperPanel } = await import('./developer-panel.mjs');
      const panel = $('developer-panel');
      panel.append($('developer-template').content);
      developer = new DeveloperPanel({ panel, api, ui, onError: notice });
    }
    if (current === 'developer') await developer.open();
  },
  mobile: () => mobile.open(),
  clipping: () => clipping.open(),
  telegram: () => telegram.open(),
  discord: async () => {
    const pending = dirty.has('discord-panel');
    await discord.open({ refresh: pending });
    if (!pending) captureDrafts('discord-panel');
  },
  updates: () => updates.refresh(),
  applications: () => applications.refresh({ includeComputer: false }),
  computer: async () => {
    const [access, task] = await Promise.all([
      raw.computerAccessStatus(),
      raw.computerTaskStatus(),
    ]);
    applications.showComputerAccess(access);
    applications.showComputerTask(task);
    await applications.realtime.open();
    if (!dirty.has('computer-access-panel')) {
      await applications.appearance.open();
      captureDrafts('computer-access-panel');
    }
  },
  languages: () => language.refreshAvailability(),
  audio: () => audioRouting.open(),
  time: () => time.refresh(),
  files: () => files.recovery(),
  screen: () => screenCommand({ action: 'state' }),
  calls: () => runCallAudio('state'),
  'youtube-music': () => runYouTubeMusic('status'),
  music: async () => {
    const pending = dirty.has(music.panel.id);
    await music.open({ preserveDraft: pending });
    if (!pending) captureDrafts(music.panel.id);
  },
};
const sectionLoads = new Map();
function loadSection(id) {
  if (!sectionLoads.has(id)) {
    const loading = Promise.resolve()
      .then(sectionLoaders[id])
      .finally(() => sectionLoads.delete(id));
    sectionLoads.set(id, loading);
  }
  return sectionLoads.get(id);
}

function presentSettingsShell() {
  if (firstContentFrame) return;
  firstContentFrame = (async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    finishSettingsLoading();
    settingsGuide.refresh();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await raw.settingsRendered();
  })().catch((error) => {
    console.error('Settings first frame failed:', error);
    notice(error.message);
    firstContentFrame = null;
  });
}

function navigateFromSidebar(id, match = null) {
  if (settingsVisible && current !== id && !applyingDraft && !resettingSettings)
    void interfaceSounds.play('tab-switch');
  return navigate(id, null, match);
}

async function navigate(id, focus = null, match = null) {
  settleRestart(false);
  id = settingsSection(id);
  const row = SETTINGS_SECTIONS.find(([section]) => section === id);
  if (!row || applyingDraft || resettingSettings) return;
  if (skillState[SKILL_BY_SECTION[id]?.id]?.supported === false) {
    notice('This skill is available on Windows.');
    return;
  }
  const revision = ++navigationRevision;
  try {
    const previous = current;
    const panel = $(row[2]);
    const panels = id === 'microphone' ? [panel, companion.panel] : [panel];
    const needsLoad =
      Object.hasOwn(sectionLoaders, id) &&
      (id !== 'resources' || !resourceMonitor) &&
      (id !== 'characters' || !charactersPanel) &&
      (id !== 'credits' || !credits) &&
      (id !== 'avatar-gallery' || !avatarGallery);
    rememberLocation();
    locationSuspended = false;
    current = id;
    busy = needsLoad;
    navigation.querySelector('[aria-current]')?.removeAttribute('aria-current');
    navigation.querySelector('[data-section="' + id + '"]')?.setAttribute('aria-current', 'page');
    settingsGuide.close({ restoreFocus: false });
    if (previous && previous !== id) {
      companion.stopTeleportPreviewSound();
      if (previous === 'teleport') companion.stopDragLightningPreview();
      if (previous === 'microphone') {
        stopMicrophoneMonitor();
        companion.stopWakePreview();
      }
      if (previous === 'voice') {
        void models.voices.stopPreview();
        voiceApi.clearPreview();
      }
      if (previous === 'developer') developer?.close();
      if (previous === 'support') companion.showSupportFrame(false);
      closeRequested = false;
      notice();
    }
    avatarGallery?.setActive(id === 'avatar-gallery');
    charactersPanel?.setActive(id === 'characters' && settingsVisible);
    resourceMonitor?.setActive(id === 'resources' && settingsVisible);
    if (id !== 'dialogue') companion.savedMemory.close();
    panelLoading(needsLoad ? panels : []);
    for (const candidate of document.querySelectorAll('.preferences-panel, #dimming-panel'))
      candidate.hidden = !panels.includes(candidate);
    if (settingsVisible && previous && previous !== id)
      for (const view of panels) revealPanel(view, { offset: 4 });
    if (SKILL_BY_SECTION[id]) panel.prepend(skillHeader);
    showSkillSettings();
    settingsGuide.refresh();
    if (id === 'voice' || id === 'microphone') {
      const languageControls = id === 'voice' ? voiceLanguageControls : recognitionLanguageControls;
      languageControls.lastElementChild.before(speechInstallation);
    }
    language.installScope = id === 'voice' || id === 'microphone' ? id : null;
    if (language.installScope) language.details();
    companion.panel.toggleAttribute('data-microphone-section', id === 'microphone');
    if (panels.includes(companion.panel)) {
      companion.showTab(['bug', 'support'].includes(id) ? id : 'settings');
      if (!['bug', 'support'].includes(id))
        $('companion-panel-title').textContent = ui.text(
          id === 'microphone' ? 'Wake acknowledgement' : row[1],
        );
      const allowed = companionSections.get(id) ?? [];
      for (const node of groups.values())
        node.hidden = !allowed.includes(node) || !companionSettingAvailable(node);
      windowDimming.hidden = id !== 'window';
    }
    if (id === 'voice') showVoiceSource(['local', 'api'].includes(focus) ? focus : preferredVoiceSource());
    else voiceApi.panel.hidden = true;
    restoreLocation();
    presentSettingsShell();
    if (needsLoad) {
      // Paint the selected section before requests or dynamic modules hydrate it.
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      if (revision !== navigationRevision) return;
      await loadSection(id);
      if (revision !== navigationRevision) return;
      for (const view of panels) ui.apply(ui.language, view);
    }
    if (id === 'voice') {
      language.details();
      showVoiceSource(
        ['api', 'local'].includes(focus) ? focus : preferredVoiceSource(),
      );
    }
    captureDrafts();
    syncDraftActions();
    queuePreview();
    panelLoading();
    restoreLocation();
    if (id === 'coding') coding.revealPending();
    if (id === 'credits' && credits) {
      credits.paintTeamRays();
      void credits.open();
    }
    const focusControl = {
      models: {
        context: 'models-context',
        devices: 'model-device-language',
        model: 'models-choice',
        idle: 'models-idle-unload',
      },
      voice: { api: 'voice-source-api', local: 'voice-source-local' },
    }[id]?.[focus];
    if (match) {
      if (match.root?.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
        // Help decoration can move newly mounted headings. Focus the final node.
        busy = false;
        await settingsGuide.prepare().catch(() => {});
        if (revision !== navigationRevision) return;
      }
      revealSearchMatch(match, panel);
    } else if (focusControl) {
      const control = $(focusControl);
      control.scrollIntoView({ block: 'center', behavior: 'instant' });
      const target = control.disabled ? (control.closest('.settings-card') ?? panel) : control;
      if (target !== control) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
  } catch (error) {
    if (revision === navigationRevision) notice(error.message);
  } finally {
    if (revision === navigationRevision) {
      busy = false;
      panelLoading();
      rememberLocation();
      void settingsGuide
        .prepare()
        .catch((error) => console.error('Settings guide unavailable:', error));
    }
  }
}
function dimming(value) {
  $('dimming-enabled').checked = value.enabled;
  $('dimming-level').value = value.level;
  $('dimming-softness').value = value.softness;
  $('dimming-level-value').textContent = value.level + '%';
  refreshDimmingSoftness();
}
function refreshDimmingSoftness() {
  const input = $('dimming-softness');
  const softness = new Intl.NumberFormat(ui.language, {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(dimmingFeatherRatio(Number(input.value)));
  $('dimming-softness-value').textContent = softness;
  input.setAttribute('aria-valuetext', softness);
}
function showAvatarLayout(value) {
  $('settings-portrait-zoom').value = Math.round(value.zoom * 100);
  $('settings-portrait-zoom-value').textContent = Math.round(value.zoom * 100) + '%';
}
function applyReset(value) {
  revisions = value.settingsVersions;
  pendingSkills.clear();
  showSkillSettings();
  showLoginStartup(value.loginStartup, true);
  windowToggles[0].saved = value.alwaysOnTop;
  windowToggles[1].saved = value.portrait;
  for (const setting of windowToggles) showGeneralToggle($(setting.id), setting.saved);
  latest.dimming = value.dimming;
  latest.avatarLayout = value.avatarLayout;
  companion.show(value.companion);
  dimming(value.dimming);
  showAvatarLayout(value.avatarLayout);
  effects.show(value.voiceEffects);
  speech.show(value.speech);
  initiative.show(value.initiative);
  latest.screenSettings = value.screenSettings;
  showScreenOptions(value.screenSettings);
  computerAppearance.show(value.computerAppearance);
  if (value.musicListening) music.show(value.musicListening);
  for (const panel of [
    companionPanelId,
    'dimming-panel',
    'avatar-layout',
    effects.panel.id,
    speech.panel.id,
    replayCard.id,
    initiative.panel.id,
    'screen-panel',
    'computer-access-panel',
    music.panel.id,
    ...windowToggles.map(({ id }) => id),
  ]) {
    if (panel === replayCard.id) showReplayCache(latest.voice.replyCacheSize);
    deferred.delete(panel);
    captureDrafts(panel);
  }
}
function show(snapshot) {
  showAttachmentFormats(snapshot.attachmentVision === true);
  latest = snapshot;
  activeCharacterName = snapshot.characterName ?? snapshot.characters?.entries?.find(
    ({ id }) => id === snapshot.characters?.active?.characterId,
  )?.name ?? 'Capri';
  charactersPanel?.show(snapshot.characters);
  skillState = snapshot.skills ?? {};
  callCamera = snapshot.callCamera ?? {};
  showAudioRouting(snapshot.audioRouting);
  applyLanguage(snapshot.languages.interface);
  showCallCamera();
  inferencePrivacy(snapshot.inference, ui);
  revisions = snapshot.settingsVersions;
  applications.showSpotify(snapshot.spotify);
  models.setConversationLanguage(snapshot.languages.conversation);
  models.show(snapshot.models);
  models.setIdleUnload(snapshot.modelIdlePolicy);
  updates.show(snapshot.updates);
  language.characterId = snapshot.characters?.active?.characterId ?? (snapshot.characters?.firstRun ? null : 'capri');
  companion.setCharacter(language.characterId);
  companion.lexicon.setConversation(snapshot.languages);
  companion.show(snapshot.companion);
  configureSantaHat(snapshot.companion?.holidaySantaHat !== false);
  galleryArtKey = avatarArtKey(snapshot.companion?.avatarColors);
  avatarGallery?.setArtKey(galleryArtKey);
  captureDrafts(companionPanelId);
  effects.show(snapshot.voiceEffects);
  showReplayCache(snapshot.voice.replyCacheSize);
  showVoiceDelivery(snapshot.voice.breezeDeliveryMode);
  effects.availability(!snapshot.activeTurnId && snapshot.voice.language !== 'off');
  avatarColorsCard.hidden = current !== 'appearance' || !companionSettingAvailable(avatarColorsCard);
  const guideImage = document.querySelector('#capri-guide .guide-avatar img');
  const johnny = language.characterId === 'johnny';
  const bill = language.characterId === 'bill-cipher';
  guideImage.src = bill ? 'character-previews/bill-cipher.webp'
    : johnny ? 'character-previews/johnny-guide.webp' : 'sprite.png';
  guideImage.toggleAttribute('data-headshot', johnny || bill);
  if (!bill) document.getElementById('bill-preview')?.close();
  voiceApi.characterId = language.characterId;
  language.platform = snapshot.speechPlatform ?? 'win32';
  deliveryCard.hidden = language.platform !== 'win32' || language.characterId !== 'capri';
  calculatorCard.hidden = language.platform !== 'win32';
  language.installed(snapshot.recognitionAvailability, snapshot.speechAvailability);
  language.voiceAccelerationInstalling = snapshot.voiceAccelerationInstalling;
  language.installStatus(snapshot.speechInstallation);
  language.externalVoice = snapshot.voice.source === 'api';
  language.show(snapshot.languages);
  files.show(snapshot.fileAccess);
  applications.show(snapshot.applications);
  initiative.show(snapshot.initiative);
  initiative.status(snapshot.awareness);
  speech.show(snapshot.speech);
  music.show(snapshot.musicListening);
  time.show(snapshot.time);
  dimming(snapshot.dimming);
  showLoginStartup(snapshot.loginStartup, true);
  windowToggles[0].saved = snapshot.windowSettings?.alwaysOnTop !== false;
  windowToggles[1].saved = snapshot.presence?.pinned === true;
  for (const setting of windowToggles) showGeneralToggle($(setting.id), setting.saved);
  showGeneralToggle(focusButton, snapshot.windowSettings?.focusMode);
  showAvatarLayout(snapshot.avatarLayout);
  showScreenOptions(snapshot.screenSettings);
  $('general-status').textContent = ui.text(snapshot.backend.message);
  renderNavigation();
}
let savedLanguageRevision = 0;
let languagePreviewRevision = 0;
function event(value) {
  if (value.type === 'clipping.install') {
    clipping.installation(value.progress);
    return;
  }
  if (value.type === 'clipping.status') {
    clipping.changed(value.state);
    return;
  }
  if (value.type === 'mobile.status') {
    mobile.changed(value.state);
    return;
  }
  if (value.type === 'characters.status') {
    latest.characters = value.snapshot ?? value;
    charactersPanel?.show(latest.characters);
    if (
      ['complete', 'error', 'cancelled'].includes(value.operation?.phase) &&
      latest.characterEpoch !== value.epoch
    ) {
      const epoch = value.epoch;
      clearTimeout(previewTimer);
      lastPreview = undefined;
      deferred.delete(companionPanelId);
      companion.resetPersonality();
      captureDrafts('personality-text');
      captureDrafts('communication-style');
      syncDraftActions();
      companion.savedMemory.close();
      knowledge.clear();
      void raw.bootstrap().then((snapshot) => {
        if (epoch !== latest.characters?.epoch || snapshot.characterEpoch !== epoch) return;
        const galleryActive = current === 'avatar-gallery';
        avatarGallery?.setActive(false);
        show(snapshot);
        avatarGallery?.load(
          snapshot.avatarGallery,
          snapshot.musicArtwork?.notes,
          snapshot.companion,
          snapshot.characters?.active?.characterId,
        );
        avatarGallery?.setActive(galleryActive);
        if (current === 'voice') return loadSection(current).then(() => {
          language.details();
          showVoiceSource(preferredVoiceSource());
        });
        if (['personality', 'knowledge', 'private-memory'].includes(current)) return loadSection(current);
      }).catch((error) => notice(error.message));
    }
    return;
  }
  if (value.type === 'saved-memory.changed') {
    void companion.savedMemory.load();
    return;
  }
  if (value.type?.startsWith('coding.')) {
    coding.onEvent(value);
    return;
  }
  if (value.type === 'audio-routing.changed') {
    showAudioRouting(value);
    return;
  }
  if (value.type === 'skills.settings') {
    if (value.changed === youtubeMusicSkill.id) {
      youtubeMusicStatus = '';
      youtubeMusicRequest = undefined;
    }
    skillState = value.settings;
    showSkillSettings();
    return;
  }
  if (value.type === 'settings.visibility') {
    const opening = !settingsVisible && value.visible === true;
    if (value.visible === false) {
      settleRestart(false);
      interfaceSounds.stop();
      settingsGuide.close({ restoreFocus: false });
      stopMicrophoneMonitor();
      companion.stopWakePreview();
      companion.stopTeleportPreviewSound();
      companion.stopDragLightningPreview();
    }
    settingsVisible = value.visible === true;
    if (opening) {
      if (current === 'mobile') void mobile.open();
      revealPanel($('companion'), { duration: 230 });
      void interfaceSounds.play('menu-open-side');
    }
    companion.showSupportFrame(settingsVisible && current === 'support');
    syncCameraPreview();
    credits?.setVisible(value.visible === true);
    avatarGallery?.setVisible(settingsVisible);
    charactersPanel?.setActive(settingsVisible && current === 'characters');
    resourceMonitor?.setActive(settingsVisible && current === 'resources');
    developer?.setVisible(value.visible === true && current === 'developer');
    if (value.visible === true && current === 'developer') void developer?.refresh();
    return;
  }
  if (value.type === 'companion.settings') {
    if (value.characterEpoch !== undefined && value.characterEpoch !== latest.characterEpoch)
      return;
    configureSantaHat(value.settings?.holidaySantaHat !== false);
    galleryArtKey = avatarArtKey(value.settings?.avatarColors);
    avatarGallery?.setArtKey(galleryArtKey);
  }
  if (value.preview === true) return;
  const companionShortcut = value.monitorChange ?? value.holidayLightModeChange;
  if (value.type === 'companion.settings' && companionShortcut && companionDraft.baseline) {
    // Rebase the shortcut fields without discarding the other open settings.
    companion.value = { ...companion.value, ...companionShortcut };
    if (value.monitorChange) companion.showMonitorDisplay(value.monitorChange);
    if (value.holidayLightModeChange) {
      companion.get('holiday-light-mode').value = value.holidayLightModeChange.holidayLightMode;
      companion.holidayControls();
    }
    companionDraft.baseline = JSON.stringify({
      ...JSON.parse(companionDraft.baseline),
      ...companionShortcut,
    });
    if (deferred.has(companionPanelId)) deferred.set(companionPanelId, value.settings);
    else revisions.companion = value.settingsVersions.companion;
    void queuePreview(true).catch((error) => notice(error.message));
    return;
  }
  if (value.type === 'music.status' || value.type === 'music-listening.status') {
    const snapshot = value.state ?? value;
    latest.musicListening = snapshot;
    if (dirty.has(music.panel.id)) {
      music.status(snapshot);
      deferred.set(music.panel.id, snapshot);
    } else {
      music.show(snapshot);
      captureDrafts(music.panel.id);
    }
    if (value.settingsVersions?.musicListening !== undefined)
      revisions.musicListening = value.settingsVersions.musicListening;
    return;
  }
  if (value.type === 'window.focus-mode') {
    showGeneralToggle(focusButton, value.active);
    return;
  }
  const windowToggle = windowToggles.find(({ event }) => event === value.type);
  if (windowToggle) {
    windowToggle.saved = value.active;
    if (!dirty.has(windowToggle.id)) {
      showGeneralToggle($(windowToggle.id), value.active);
      captureDrafts(windowToggle.id);
    }
    return;
  }
  if (value.type === 'microphone.device-changed') {
    audioRouting.show({ microphone: { deviceId: value.deviceId, deviceLabel: value.deviceLabel } });
    if (current === 'microphone') {
      stopMicrophoneMonitor();
      void devices();
    }
    return;
  }
  if (value.type === 'microphone.monitor-stop') {
    stopMicrophoneMonitor();
    return;
  }
  if (value.type === 'computer.realtime') {
    applications.realtime.update(value.state);
    return;
  }
  if (value.type === 'computer.task') {
    applications.showComputerTask(value);
    return;
  }
  if (value.type === 'computer-access') {
    applications.showComputerAccess(value.settings);
    if(current==='computer')void applications.realtime.open();
    if (value.fileAccess) files.show(value.fileAccess);
    return;
  }
  if (value.type === 'application.access') {
    applications.showAccess(value.settings);
    if(current==='computer')void applications.realtime.open();
    return;
  }
  if (value.type === 'brain.status') {
    knowledge.show(value.settings);
    return;
  }
  if (value.type === 'private-memory.status') {
    knowledge.privateMemory.show(value.settings);
    return;
  }
  if (value.type === 'core.capabilities') {
    latest = { ...latest, coreCapabilities: value.capabilities };
    showMemoryReadiness(value.capabilities);
    return;
  }
  if (value.type === 'workflow.status') {
    workflows.status(value.settings);
    return;
  }
  if (value.type === 'settings.resume') {
    if (!document.hidden) rememberLocation();
    lastPreview = undefined;
    locationSuspended = false;
    if (!current) void navigate(location.section);
    else {
      restoreLocation();
      queuePreview();
    }
    return;
  }
  if (value.type === 'settings.navigate') {
    lastPreview = undefined;
    void navigate(value.section, value.focus);
    return;
  }
  if (value.type === 'settings.restart-request') {
    void close(value.id).catch((error) => {
      settleRestart(false);
      notice(error.message);
    });
    return;
  }
  if (value.type === 'settings.close-request') {
    void close();
    return;
  }
  if (value.type === 'settings.screen-state') {
    showScreen(value.state);
    return;
  }
  if (value.type === 'settings.call-audio' || value.type === 'call-audio.reset') {
    callAudio = value.state ?? {
      supported: callAudio.supported,
      allowModel: callAudio.allowModel,
      callVoiceVolume: callAudio.callVoiceVolume,
    };
    showCallAudio();
    const ready = callAudio.callOutputReady === true;
    const deviceId = callAudio.deviceId ?? '';
    const previousOutput = audioRouting.value?.callOutput;
    if (previousOutput?.ready !== ready || previousOutput?.deviceId !== deviceId)
      audioRouting.show({ callOutput: { ready, deviceId } });
    return;
  }
  if (value.type === 'call-camera.state') {
    callCamera = value.state ?? {};
    showCallCamera();
    return;
  }
  if (value.type === 'call-camera.preview-frame') {
    void drawCameraPreview(value.bytes);
    return;
  }
  if (value.type === 'settings.call-setup') {
    callSetup = value.state ?? { phase: 'idle' };
    showCallAudio();
    return;
  }
  if (value.type === 'settings.cursor-prank-progress') {
    companion.showPrankProgress(value.seconds);
    return;
  }
  if (value.type === 'confirmation.request') {
    void confirmationRequests.request(value).catch((error) => notice(error.message));
    return;
  }
  if (value.type === 'confirmation.closed') {
    confirmationRequests.close(value.id);
    return;
  }
  if (value.type === 'settings.glitch') {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    cancelAnimationFrame(event.glitchFrame);
    const received = performance.now(),
      offset = Math.max(0, Date.now() - value.timestamp);
    const draw = (now) => {
      const frame = interferenceFrame(value.start + offset + now - received, value.eventAt, false, {
        enabled: value.settings.glitchEnabled,
        strength: value.settings.glitchStrength / 100,
        intervalMs: value.settings.glitchIntervalSeconds * 1000,
        events: value.settings.glitchEvents,
      });
      document.body.style.setProperty('--glitch-strength', String(frame.strength));
      document.body.style.setProperty('--glitch-x', frame.x + 'px');
      document.body.style.setProperty('--glitch-y', frame.y + 'px');
      if (now - received < 850) event.glitchFrame = requestAnimationFrame(draw);
      else document.body.style.setProperty('--glitch-strength', '0');
    };
    event.glitchFrame = requestAnimationFrame(draw);
    return;
  }
  const updatesMap = {
    'companion.settings': [companion, 'show'],
    'voice.effects': [effects, 'show'],
    'file-access': [files, 'show'],
    applications: [applications, 'show'],
    'initiative.settings': [initiative, 'show'],
    'speech.settings': [speech, 'show'],
    'models.status': [models, 'show'],
    'updates.status': [updates, 'show'],
    'spotify.settings': [applications, 'showSpotify'],
  };
  if (value.type === 'huggingface.status') models.hub.show(value);
  if (value.type === 'model-devices.voice-setup') {
    spokenDevices.voiceSetupStatus(value.settings, current === 'voice');
    models.devices.voiceSetupStatus(value.settings, current === 'models');
  }
  if (value.type === 'voice-catalog.status') {
    language.voiceAccelerationInstalling = value.phase === 'installing' && (value.cuda || value.rocm);
    models.voices.show(value);
    if (value.phase === 'ready' && spokenDevices.setup?.phase !== 'installing') {
      if (current === 'voice') void spokenDevices.refresh();
      else if (current === 'models') void models.devices.refresh({ preserveLanguage: true });
    }
  }
  if (value.type === 'voice-training.status') models.voices.trainingStatus(value);
  if (value.type === 'chess.engine') chess.showEngine(value.engine);
  if (value.type === 'chess.watch') chess.updateTracking(value);
  if (value.type === 'initiative.status') {
    initiative.status(value.settings);
    return;
  }
  if (value.type === 'initiative.activity') {
    initiative.activity(value.settings);
    return;
  }
  if (value.type === 'dimming') {
    latest.dimming = value.settings;
    if (!dirty.has('dimming-panel')) {
      dimming(value.settings);
      captureDrafts('dimming-panel');
    }
  }
  if (value.type === 'languages') {
    companion.lexicon.setConversation(value.settings);
    const revision = ++savedLanguageRevision;
    void prepareInterfaceLocale(value.settings.interface)
      .then(() => {
        if (revision !== savedLanguageRevision) return;
        if (JSON.stringify(language.draft()) === language.savedDraft) {
          language.show(value.settings);
          captureDrafts('language-panel');
          revisions.languages = value.settingsVersions?.languages ?? revisions.languages;
        } else {
          deferred.set('language-panel', value.settings);
          if (!writes.size && !resettingSettings)
            notice('Settings changed elsewhere. Apply or discard your draft.');
        }
        return previewInterfaceLanguage(language.draft().interface);
      })
      .catch((error) => notice(error.message));
  }
  if (value.type === 'avatar.layout') {
    latest.avatarLayout = value.layout;
    if (value.reset || !dirty.has('avatar-layout')) {
      showAvatarLayout(value.layout);
      captureDrafts('avatar-layout');
      if (value.reset) syncDraftActions();
    }
  }
  if (value.type === 'speech-install.status') {
    language.installStatus(value.settings ?? value);
    models.voices.speechStatus(value.settings ?? value);
  }
  if (value.type === 'asr-models.status') asrModels.show(value.settings);
  if (value.type === 'speech-components') {
    language.installed(value.recognitionAvailability, value.speechAvailability);
    language.details();
  }
  if (value.type === 'voice.settings') {
    latest.voice = value;
    spokenDevices.voiceRuntime(value.computeDevice);
    models.devices.voiceRuntime(value.computeDevice);
    if (!dirty.has(replayCard.id)) {
      showReplayCache(value.replyCacheSize);
      captureDrafts(replayCard.id);
    }
    if (!dirty.has(deliveryCard.id)) {
      showVoiceDelivery(value.breezeDeliveryMode);
      captureDrafts(deliveryCard.id);
    }
    if (audioRouting.value?.voiceVolume !== value.volume)
      audioRouting.show({ voiceVolume: value.volume });
    language.externalVoice = value.source === 'api';
    language.details();
    effects.availability(!latest.activeTurnId && !latest.playbackBusy && value.language !== 'off');
  }
  if (value.type === 'settings.activity') {
    latest.activeTurnId = value.chat;
    latest.playbackBusy = value.playback;
    effects.availability(!value.chat && !value.playback && latest.voice.language !== 'off');
  }
  if (value.type === 'time.changed') time.show(value.objects);
  if (value.type === 'backend') $('general-status').textContent = ui.text(value.message);
  const update = updatesMap[value.type];
  if (update) {
    const id = update[0].panel?.id;
    if (update[0] === updates && dirty.has(id)) {
      updates.show(value.settings ?? value);
      return;
    }
    if (!dirty.has(id)) {
      update[0][update[1]](value.settings ?? value);
      captureDrafts(id);
      const group = {
        'companion.settings': 'companion',
        'speech.settings': 'speech',
        'initiative.settings': 'initiative',
      }[value.type];
      if (group && value.settingsVersions) revisions[group] = value.settingsVersions[group];
    } else {
      deferred.set(id, value.settings ?? value);
      if (!writes.size && !resettingSettings)
        notice('Settings changed elsewhere. Apply or discard your draft.');
    }
  }
}
async function previewInterfaceLanguage(locale) {
  const revision = ++languagePreviewRevision;
  await prepareInterfaceLocale(locale);
  if (revision !== languagePreviewRevision || language.draft().interface !== locale) return;
  applyLanguage(locale);
  renderNavigation();
}
for (const name of ['input', 'change', 'click'])
  document.addEventListener(name, (event) => {
    if (!event.target.closest('.preferences-panel') || applyingDraft || resettingSettings) return;
    if (event.target.id === 'language-interface') {
      void previewInterfaceLanguage(language.draft().interface).catch((error) =>
        notice(error.message),
      );
    }
    if (event.target.id === 'language-conversation')
      models.setConversationLanguage(language.draft().conversation);
    settingsChanged();
  });
$('settings-window-close').onclick = () =>
  document.body.hasAttribute('data-settings-loading') ? raw.closeSettings() : close();
search.oninput = renderNavigation;
search.onkeydown = (event) => {
  if (event.isComposing || !search.value) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    results.querySelector('button')?.click();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    search.value = '';
    renderNavigation();
  }
};
window.addEventListener('capri-open-models', () => navigate('models'));
window.addEventListener('capri-open-updates', () => navigate('updates'));
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  // The global stop shortcut and the Settings web contents can both receive
  // the same Escape. Consume it once, even if the host acknowledged it first.
  if (applications.realtimeActive || performance.now() < applications.realtimeStopUntil) {
    e.preventDefault();
    if (applications.realtimeActive) void applications.realtime.act('stop');
    return;
  }
  if (document.querySelector('dialog[open], select:open')) return;
  if (document.body.hasAttribute('data-settings-loading')) {
    void raw.closeSettings();
    return;
  }
  void close();
});
let settingsInitialized = false;
const eventsDuringInitialization = new Map();
raw.onEvent((value) => {
  if (settingsInitialized) event(value);
  else {
    const key = value.type === 'settings.resume' ? 'settings.navigate' : value.type;
    eventsDuringInitialization.set(key, value);
  }
});
try {
  const snapshot = await raw.bootstrap();
  await prepareInterfaceLocale(snapshot.languages.interface);
  show(snapshot);
  addDraft(
    'api',
    inference.panel.id,
    () => JSON.stringify(inference.draftState()),
    (modelSettings) => inference.applyDraft(modelSettings),
    () => inference.discardDraft(),
  );
  for (const draft of drafts)
    if (!['microphone-device', 'discord-panel', 'computer-access-panel'].includes(draft.panel))
      draft.baseline = draft.read();
  settingsInitialized = true;
  for (const value of eventsDuringInitialization.values()) event(value);
  eventsDuringInitialization.clear();
  await raw.settingsReady();
} catch (error) {
  console.error('Settings initialization failed:', error);
  notice(error.message);
}
