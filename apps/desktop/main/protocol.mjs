// SPDX-License-Identifier: GPL-3.0-only
import { billSprite } from './bill-bricks.mjs';
import { readFileSync } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { artKeyFromUrl, isAvatarArt } from '../renderer/avatar-colors.mjs';
export const DESKTOP_CSP =
  "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob:; media-src blob:; connect-src capri://desktop/shared/languages.json capri://desktop/shared/interface-locales.json capri://desktop/shared/report-categories.json capri://desktop/locales/; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
const AVATAR_CSP = DESKTOP_CSP.replace(
  'connect-src ',
  'connect-src capri://desktop/model/ capri://desktop/capri-wave.webp capri://desktop/mannequin-wave.webp capri://desktop/avatar-face-poses.json capri://desktop/avatar-face-gestures.json ',
);
const UI_SOUND_CSP = AVATAR_CSP.replace('connect-src ', 'connect-src capri://desktop/ui-sounds/ ');
// Allow the local visual config on character surfaces and their Settings preview.
const withBillVisuals = policy => policy.replace(
  'connect-src ', 'connect-src capri://desktop/bill-cipher.visuals.json ',
);
const immutableReads = new WeakMap();

async function resourceSize(handle, maximum) {
  const stat = await handle.stat();
  if (!stat.isFile() || stat.size > maximum)
    throw Object.assign(Error('Desktop resource exceeds its file budget'), {
      code: 'CAPRI_RESOURCE_LIMIT',
    });
  return stat.size;
}

async function readBoundedResource(entry) {
  await using handle = await open(entry.file, 'r');
  const size = await resourceSize(handle, entry.maximumBytes);
  const bytes = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await handle.read(bytes, offset, size - offset, offset);
    if (!bytesRead) break;
    offset += bytesRead;
  }
  return bytes.subarray(0, offset);
}

function readAsyncResource(entry) {
  if (!entry.maximumBytes) return readFile(entry.file);
  if (!entry.immutable) return readBoundedResource(entry);
  if (!immutableReads.has(entry)) {
    const operation = readBoundedResource(entry).catch((error) => {
      immutableReads.delete(entry);
      throw error;
    });
    immutableReads.set(entry, operation);
  }
  return immutableReads.get(entry);
}

async function streamResource(entry) {
  const handle = await open(entry.file, 'r');
  try {
    const size = await resourceSize(handle, entry.maximumBytes);
    if (size) return Readable.toWeb(handle.createReadStream({ start: 0, end: size - 1 }));
  } catch (error) {
    await handle.close();
    throw error;
  }
  await handle.close();
  return Buffer.alloc(0);
}

export function resourceResponse(request, resources, { attachments, avatarRecolor, nativeImage } = {}) {
  const url = new URL(request.url);
  const artKey = avatarRecolor && isAvatarArt(url.pathname) ? artKeyFromUrl(url.href) : '';
  const trusted =
    url.protocol === 'capri:' &&
    url.hostname === 'desktop' &&
    request.method === 'GET' &&
    (!url.search || (artKey && url.search === '?c=' + artKey)) &&
    !url.hash &&
    !url.username &&
    !url.password &&
    !url.port;
  const image =
    trusted && /^\/attachments\/([a-f0-9-]{36})\/(thumb|preview)\.png$/.exec(url.pathname);
  if (image) {
    const respond = (bytes) => bytes
      ? new Response(bytes, {
          headers: {
            'content-type': 'image/png',
            'content-security-policy': "default-src 'none'",
            'x-content-type-options': 'nosniff',
            'cross-origin-resource-policy': 'same-origin',
            'cache-control': 'no-store',
          },
        })
      : new Response('Not found', { status: 404 });
    if (attachments?.readAsync) return attachments.readAsync(image[1], image[2]).then(respond);
    return respond(attachments?.read(image[1], image[2]));
  }
  const entry = trusted ? resources.get(url.pathname) : null;
  if (!entry) return new Response('Not found', { status: 404 });
  const respond = (bytes, type = entry.type) =>
    new Response(nativeImage && type === 'image/png' && url.pathname.startsWith('/characters/bill-cipher/')
      ? billSprite(nativeImage, bytes, url.pathname) : bytes, {
      headers: {
        'content-type': type,
        'content-security-policy':
          url.pathname === '/settings.html'
            ? withBillVisuals(UI_SOUND_CSP).replace(
                'connect-src ',
                'connect-src capri://desktop/index.html capri://desktop/hall-of-fame.json ',
              )
            : url.pathname === '/index.html'
              ? withBillVisuals(UI_SOUND_CSP)
              : url.pathname === '/avatar-detach.html'
                ? withBillVisuals(AVATAR_CSP)
                : DESKTOP_CSP,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      },
    });
  const fail = (error) => {
    if (error.code === 'ENOENT') return new Response('Not found', { status: 404 });
    if (error.code === 'CAPRI_RESOURCE_LIMIT') return new Response('Resource too large', { status: 413 });
    throw error;
  };
  if (artKey)
    return avatarRecolor.image(entry.file, url.pathname, artKey).then(
      (bytes) => respond(bytes, 'image/png'),
      () => new Response('Avatar artwork unavailable', { status: 503 }),
    );
  if (entry.stream) return streamResource(entry).then(respond, fail);
  if (entry.asyncRead) return readAsyncResource(entry).then(respond, fail);
  try {
    return respond(readFileSync(entry.file));
  } catch (error) {
    return fail(error);
  }
}
