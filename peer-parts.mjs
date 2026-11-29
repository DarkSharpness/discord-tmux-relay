import { lstat, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isPeerSender, maxPeerSourceBytes, peerSourceName, peerText } from './peer-relay.mjs';

const firstPart = /^\*\*━━━━ (?:Reply|回复) ([1-9]\d*)(?: · 1\/([1-9]\d*))? ━━━━\*\*(?:\r?\n\r?\n|$)/;
const laterPart = /^\*\*↳ (?:Reply|回复) ([1-9]\d*) · ([1-9]\d*)\/([1-9]\d*)\*\*(?:\r?\n\r?\n|$)/;
const tableMissingPreview = 'Table image unavailable; the complete table is attached.';
const tableSource = /^table-([1-9]\d*)\.md$/;
const tableImage = /^table-([1-9]\d*)-[1-9]\d*\.png$/;
const formulaImage = /^formula-[1-9]\d*\.png$/;
const snowflake = /^\d{17,20}$/;
const controls = /[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/g;

const attachments = message => [...(message.attachments?.values() ?? [])];

export async function readPeerAttachment(file, channel, request = fetch) {
  const url = new URL(file.url);
  const path = url.pathname.split('/');
  if (url.origin !== 'https://cdn.discordapp.com' || url.username || url.password || url.hash ||
      path[1] !== 'attachments' || path[2] !== channel || path[3] !== file.id || path.length !== 5 ||
      !snowflake.test(file.id) || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > maxPeerSourceBytes)
    throw Error('Invalid Discord Markdown attachment.');
  const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok || !response.body) throw Error('Could not read the Discord Markdown attachment.');
  const reader = response.body.getReader(), buffers = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > file.size) throw Error('Discord Markdown attachment exceeded its declared length.');
      buffers.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (size !== file.size) throw Error('Discord Markdown attachment was incomplete.');
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(buffers));
}

async function legacyMarkdown(parts, channel, read) {
  const ordered = [], sources = new Map();
  for (const { message, content } of parts) {
    if (content && content !== tableMissingPreview) ordered.push(content);
    for (const file of attachments(message)) {
      const source = tableSource.exec(file.name);
      const image = tableImage.exec(file.name);
      if (source || image) {
        const key = (source ?? image)[1];
        if (!sources.has(key)) {
          const table = { key, source: null };
          sources.set(key, table);
          ordered.push(table);
        }
        if (source) sources.get(key).source = file;
      } else if (formulaImage.test(file.name) && file.description && file.description.length < 1000) {
        ordered.push('\n\n$$\n' + file.description + '\n$$\n\n');
      } else {
        throw Error('A numbered reply part has an attachment without complete text source.');
      }
    }
  }
  let body = '';
  for (const piece of ordered) {
    if (typeof piece === 'string') body += piece;
    else {
      if (!piece.source) throw Error('A numbered reply did not include its original Markdown table.');
      body += '\n\n' + await read(piece.source, channel) + '\n\n';
    }
    if (Buffer.byteLength(body) > maxPeerSourceBytes) throw Error('The combined Markdown reply exceeds the relay size limit.');
  }
  return body;
}

export class PeerMessages {
  constructor({ read = readPeerAttachment, timeout = 120_000 } = {}) {
    this.groups = new Map();
    this.read = read;
    this.timeout = timeout;
  }

  async receive(message, binding, ownId) {
    if (!isPeerSender(message, ownId)) return null;
    const content = message.content ?? '';
    const files = attachments(message);
    const addressedSource = files.find(file => file.name === peerSourceName);
    if (addressedSource && message.mentions?.users?.has(ownId) &&
        (content.trim() === `<@${ownId}>` || content.trim() === `<@!${ownId}>`)) {
      try {
        return { message, body: await this.read(addressedSource, binding.channel), file: true };
      } catch (error) {
        return { message, error };
      }
    }

    const heading = firstPart.exec(content);
    const continuation = laterPart.exec(content);
    if (!heading?.[2] && !continuation) {
      const body = peerText(message, ownId);
      return body ? { message, body } : null;
    }
    const part = heading ?? continuation;
    const number = part[1], index = heading ? 1 : Number(part[2]), total = Number(heading ? part[2] : part[3]);
    if (total < 2 || total > 256 || index > total || (continuation && index < 2)) return null;
    const key = JSON.stringify([binding.channel, message.author.id, number]);
    let group = this.groups.get(key);
    if (group && group.binding !== binding) {
      this.forget(key);
      group = undefined;
    }
    if (heading) {
      if (!peerText(message, ownId)) return null;
      if (group?.first.id === message.id) return null;
      if (group) this.forget(key);
      group = { first: message, binding, total, parts: new Map() };
      group.timer = setTimeout(() => {
        this.forget(key);
        group.first.react?.('⚠️').catch(() => {});
      }, this.timeout);
      group.timer.unref?.();
      this.groups.set(key, group);
    }
    if (!group || group.total !== total || group.parts.has(index)) return null;
    group.parts.set(index, { message, content: content.slice(part[0].length) });
    if (group.parts.size !== total) return null;

    this.forget(key);
    try {
      const parts = Array.from({ length: total }, (_, i) => group.parts.get(i + 1));
      const source = await legacyMarkdown(parts, binding.channel, this.read);
      const combined = { ...group.first, content: firstPart.exec(group.first.content)[0] + source };
      const body = peerText(combined, ownId);
      if (!body) throw Error('The combined reply lost its original bot mention.');
      return { message: group.first, body, file: true };
    } catch (error) {
      return { message: group.first, error };
    }
  }

  forget(key) {
    clearTimeout(this.groups.get(key)?.timer);
    this.groups.delete(key);
  }

  disconnect(binding) {
    for (const [key, group] of this.groups) {
      if (group.binding === binding) this.forget(key);
    }
  }
}

export async function writePeerMarkdown(directory, messageId, body) {
  const source = body.replace(controls, '').trim();
  if (!snowflake.test(messageId) || !source || Buffer.byteLength(source) > maxPeerSourceBytes)
    throw Error('Invalid peer Markdown message.');
  await mkdir(directory, { mode: 0o700, recursive: true });
  const info = await lstat(directory);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077))
    throw Error('Peer Markdown storage must be a private relay directory.');
  const file = join(directory, messageId + '.md');
  await writeFile(file, source, { flag: 'wx', mode: 0o600 });
  return file;
}
