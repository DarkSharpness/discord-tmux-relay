import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { addressedText, directPeerInput, directPeerReply, memberChatInput, peerPrompt, sendPeerInput } from './peer-relay.mjs';
import { PeerMessages, readPeerAttachment } from './peer-parts.mjs';

const own = '1000000000000000001', peer = '1000000000000000002';
const stranger = '1000000000000000003', channel = '1000000000000000004';
const nonce = 'abcdefghijk';
const bot = id => ({ id, bot: true });
const mention = `<@${own}>`;
const message = (content, data = {}) => ({
  id: '1000000000000000005', channelId: channel, author: bot(peer), content,
  webhookId: null, mentions: { users: new Set([own]) }, ...data
});
const open = item => directPeerInput(item, own, text => text);

const owner = { id: stranger, bot: false };
assert.equal(addressedText(message('Ordinary human chat', { author: owner }), own), null);
assert.equal(addressedText(message(`Let's discuss ${mention} later`, { author: owner }), own), null);
assert.equal(addressedText(message(`<@${peer}> ${mention} Second mention`, { author: owner, mentions: { users: new Set([peer, own]) } }), own), null);
assert.equal(addressedText(message(`${mention} Human request`, { author: owner }), own), 'Human request');

assert.equal(open(message('An ordinary reply')), null);
assert.equal(open(message(`An example of ${mention} mid-sentence`)), null);
assert.equal(open(message(`> ${mention} quoted example`)), null);
assert.equal(open(message(`\`\`\`\n${mention} example\n\`\`\``)), null);
assert.match(open(message(`${mention} check this`, { author: bot(stranger) })), /check this/);
assert.equal(open(message(`${mention} check this`, { author: bot(own) })), null);
assert.equal(open(message(`${mention} check this`, { author: { id: stranger } })), null);
assert.equal(open(message(`<@${stranger}> check this`)), null);
assert.equal(open(message(`${mention} check this`, { webhookId: stranger })), null);
assert.equal(open(message(`${mention} check this`, { mentions: { users: new Set() } })), null);
assert.match(open(message(`${mention}\nCan you check this?`)), /Can you check this\?/);
const grouped = '**━━━━ Reply 123 ━━━━**\n\n';
const suppressed = { mentions: { users: new Set() } };
assert.match(open(message(grouped + mention + ' Could you check this?', suppressed)), /Could you check this\?/);
assert.match(open(message(grouped + 'Here is the question for the other bot.\n\n' + mention + ' Can you review this?', suppressed)), /Can you review this\?/);
assert.doesNotMatch(open(message(grouped + 'Intro stays in Discord.\n\n' + mention + ' Send this', suppressed)), /Intro stays/);
assert.match(open(message('**━━━━ 回复 123 · 1/2 ━━━━**\r\n\r\n' + mention + ' First part', suppressed)), /First part/);
assert.equal(open(message('**↳ Reply 123 · 2/2**\n\n' + mention + ' Continuation', suppressed)), null);
assert.equal(open(message(grouped + '> ' + mention + ' quoted example', suppressed)), null);
assert.equal(open(message(grouped + `Mentioned ${mention} in passing`, suppressed)), null);
assert.equal(open(message(grouped + 'One paragraph\n' + mention + ' still part of that paragraph', suppressed)), null);
assert.equal(open(message(grouped + '~~~md\n\n' + mention + ' example in a fence\n~~~', suppressed)), null);
assert.match(open(message(grouped + '~~~md\n\n' + mention + ' example in a fence\n~~~\n\n' + mention + ' send this part', suppressed)), /send this part/);
assert.equal(open(message(grouped + `<@${peer}> Another target`, suppressed)), null);
assert.equal(open(message(grouped + mention + ' Spoof', { ...suppressed, webhookId: stranger })), null);
assert.equal(addressedText(message(grouped + mention + ' Human chat', { ...suppressed, author: owner }), own), null);
let lookups = 0;
const members = [
  { id: peer, user: { bot: true, username: 'other-bot' }, nickname: 'Claude' },
  { id: stranger, user: { bot: false, username: 'person' } },
  { id: own, user: { bot: true, username: 'my-bot' } }
];
let allow = true;
const discordChannel = {
  guild: { members: {
    fetch: async id => { lookups++; return members.find(member => member.id === id); },
    search: async ({ query }) => {
      lookups++;
      return new Map(members.filter(member => [member.user.username, member.nickname]
        .some(name => name?.toLowerCase().startsWith(query.toLowerCase()))).map(member => [member.id, member]));
    }
  } },
  permissionsFor: () => ({ has: () => allow })
};
const out = text => directPeerReply(text, discordChannel, own, nonce);
assert.equal(await out('No address means no delivery.'), null);
assert.equal(await out('Here is an example with @Claude'), null);
assert.equal(await out('@Claude'), null);
assert.equal(lookups, 0);
assert.equal(await out('@person Hello'), null);
assert.equal(await out('@my-bot Hello'), null);
assert.equal(await out(`<@${own}> Hello`), null);
allow = false;
assert.equal(await out('@Claude Hello'), null);
allow = true;
const outgoing = await out('@Claude\nWhat do you think?');
assert.equal(outgoing.content, `<@${peer}> What do you think?`);
assert.deepEqual(await out(`<@${peer}> What do you think?`), outgoing);
assert.deepEqual(outgoing.allowedMentions, { parse: [], users: [peer], repliedUser: false });
assert.equal(outgoing.nonce, nonce);
assert.equal(outgoing.enforceNonce, true);
const long = await out('@Claude ' + 'a'.repeat(2000));
assert.equal(long.content, `<@${peer}>`);
assert.equal(long.files[0].name, 'relay-message.md');
assert.equal(long.files[0].attachment.toString(), 'a'.repeat(2000));
const table = '| 列 | 值 |\n| --- | --- |\n| 一个 | two |';
const withTable = await out('@Claude Use this table\n\n' + table);
assert.equal(withTable.content, `<@${peer}>`);
assert.equal(withTable.files[0].attachment.toString(), 'Use this table\n\n' + table);
assert.equal(withTable.renderText, withTable.files[0].attachment.toString());

const text = 'Quoted content for the paired Claude.';
const composer = (draft, options = {}) => ({
  text: draft, input: { draft, framed: true, index: 1, lineCount: 1 }, composerFocused: true, ...options
});
let pasted, submitted, attempts;
async function trySend(before, after, expanded, beforeExpansion) {
  let view = before;
  pasted = submitted = false;
  attempts = 0;
  await sendPeerInput({
    current: { target: { pane: '%1' } }, text, guard: async () => {},
    inputScreen: async () => view, inputBlockReason: () => null,
    pasteLiteral: async (_pane, value, beforeSubmit, beforePaste) => {
      assert.equal(value, text);
      await beforePaste();
      pasted = true;
      attempts++;
      view = after;
      await beforeSubmit(async check => {
        if (beforeExpansion) view = beforeExpansion;
        await check();
        attempts++;
        view = expanded;
      });
      submitted = true;
    }
  });
}
await trySend(composer('Suggestion', { suggestion: true }), composer('Quoted content for\n the paired Claude.'));
assert.equal(submitted, true);
assert.equal(attempts, 1);
await assert.rejects(trySend(composer('User draft'), composer(text)), /draft/);
assert.equal(pasted, false);
await assert.rejects(trySend(composer('', { text: '✻ Working (esc to interrupt)' }), composer(text)), /busy/);
assert.equal(pasted, false);
await assert.rejects(trySend(composer(''), composer('Unexpected draft ' + text)), /draft/);
assert.equal(submitted, false);
const folded = composer('[Pasted text #1 +2 lines]', { cursor: '12,10,0,1' });
await trySend(composer(''), folded, composer(text));
assert.equal(attempts, 2);
assert.equal(submitted, true);
await assert.rejects(trySend(composer(''), folded, composer('[Pasted text #1][Pasted text #2]')), /did not expand/);
assert.equal(attempts, 2);
assert.equal(submitted, false);
await assert.rejects(trySend(composer(''), folded, composer(text), { ...folded, cursor: '14,10,0,1' }), /draft changed/);
assert.equal(attempts, 1);
assert.equal(submitted, false);

const source = await readFile(new URL('./bridge.mjs', import.meta.url), 'utf8');
const handler = source.slice(source.indexOf('async function checkpointIncoming('), source.indexOf("client.on('messageCreate'"));
const build = new Function('cfg', 'state', 'peerMessages', 'peerPrompt', 'client', 'redact', 'hash', 'save', 'refresh',
  'peerTerminal', 'discover', 'sendPeerInput', 'inputScreen', 'inputBlockReason', 'pasteLiteral',
  'writePeerMarkdown', 'join', 'dir', handler + ';return handlePeerMessage;');
const binding = { channel }, s = { incoming: {}, inputs: [] };
const delivered = [], saved = [];
const file = (id, name, text) => ({
  id, name, size: Buffer.byteLength(text), url: `https://cdn.discordapp.com/attachments/${channel}/${id}/${name}`
});
const tableFile = file('1000000000000000009', 'table-1.md', table);
const attachedMarkdown = file('1000000000000000010', 'relay-message.md', table);
const tableImage = { name: 'table-1-1.png' };
const wrap = (content, id, files = [], extras = {}) =>
  message(content, { id, ...suppressed, attachments: new Set(files), react: async () => {}, ...extras });
const inbox = new PeerMessages({ read: async () => table });
const written = [];
const receive = build({ bindings: [binding] }, { [channel]: s }, inbox, peerPrompt, { user: { id: own } },
  value => value, value => value, async () => { saved.push({ ...s.incoming }); },
  async () => ({ key: 'claude' }), current => current.key, async () => ({ key: 'claude' }),
  async ({ text, guard }) => { await guard(); assert.ok(Object.values(saved.at(-1)).includes('sending')); delivered.push(text); },
  () => {}, () => {}, () => {}, async (_directory,id,value) => {
    written.push({id,value});
    return '/test/inbox/' + id + '.md';
  }, (...args) => args.join('/'), '/test');
await receive(message('An ordinary reply'));
await receive(message(grouped + `Intro paragraph.\n\n${mention} An actual addressed message`, { ...suppressed, react: async () => {} }));
await receive(message(grouped + `Intro paragraph.\n\n${mention} An actual addressed message`, { ...suppressed, react: async () => {} }));
assert.equal(delivered.length, 1);
assert.match(delivered[0], /actual addressed message/);
assert.equal(Object.values(saved.at(-1))[0], 'sent');
const opening = wrap('**━━━━ Reply 200 · 1/4 ━━━━**\n\n' + mention + ' Please check the table',
  '1000000000000000011');
const picture = wrap('**↳ Reply 200 · 2/4**', '1000000000000000012', [tableImage]);
const raw = wrap('**↳ Reply 200 · 3/4**', '1000000000000000013', [tableFile]);
const endPart = wrap('**↳ Reply 200 · 4/4**\n\nLast line.', '1000000000000000014');
await receive(opening);
await receive(endPart);
await receive({ ...picture, author: bot(stranger) });
await receive(raw);
assert.equal(delivered.length, 1);
await receive(picture);
assert.equal(delivered.length, 2);
assert.match(delivered[1], /Read the complete Markdown/);
assert.deepEqual(written[0], { id: opening.id, value: 'Please check the table\n\n' + table + '\n\nLast line.' });
assert.equal(s.incoming[opening.id], 'sent');
await receive(wrap(mention, '1000000000000000015', [attachedMarkdown], { mentions: { users: new Set([own]) } }));
assert.equal(delivered.length, 3);
assert.equal(written[1].value, table);
const wrong = await inbox.receive(wrap(mention, '1000000000000000016', [attachedMarkdown]), binding, own);
assert.equal(wrong, null);
const incomplete = new PeerMessages({ timeout: 2 });
const incompleteOpening = { ...opening, react: async emoji => { assert.equal(emoji, '⚠️'); } };
await incomplete.receive(incompleteOpening, binding, own);
await new Promise(resolve => setTimeout(resolve, 15));
assert.equal(incomplete.groups.size, 0);
assert.equal(await incomplete.receive(picture, binding, own), null);
const missingSource = new PeerMessages();
const twoParts = wrap('**━━━━ Reply 201 · 1/2 ━━━━**\n\n' + mention + ' The rendered table',
  '1000000000000000017');
await missingSource.receive(twoParts, binding, own);
assert.match((await missingSource.receive(wrap('**↳ Reply 201 · 2/2**', '1000000000000000018', [tableImage]), binding, own)).error.message,
  /original Markdown table/);
assert.equal(await readPeerAttachment(tableFile, channel, async () => new Response(table)), table);
await assert.rejects(readPeerAttachment({ ...tableFile, url: 'https://example.test/table.md' }, channel,
  async () => assert.fail('foreign host must not be requested')), /Invalid Discord/);
await assert.rejects(readPeerAttachment(tableFile, channel, async () => new Response('incomplete')), /incomplete/);

const guest = { id: stranger, bot: false, username: 'collaborator' };
const configuredOwner = { id: '1000000000000000006', bot: false, username: 'owner' };
const guild = '1000000000000000007';
const start = source.indexOf('async function handleMessage(');
const finish = source.indexOf('async function checkpointIncoming(', start);
const fromDiscord = new Function('stopping', 'cfg', 'serial', 'lab', 'state', 'client', 'addressedText', 'memberChatInput',
  'picker', 'connectionMessage', 'post', 'hash', 'redact', 'save', 'refresh', 'sendText', 'discover',
  'checkpointIncoming', 'info', 'storageError', 'dir', source.slice(start, finish) + ';return handleMessage;');
const handled = [], controls = [];
const channelState = { incoming: {}, inputs: [] };
const active = { key: 'codex:session', target: { agent: 'codex', pid: 1, start: 'time' } };
const receiveHuman = fromDiscord(false, { guild, owner: configuredOwner.id, bindings: [binding] },
  async (_channel, run) => run(), null, { [channel]: channelState }, { user: { id: own } }, addressedText,
  memberChatInput, { create: async () => 'connect' }, value => value, async () => {}, value => value,
  value => value, async () => {}, async () => active, async (_target, prompt, guard) => {
    await guard();
    handled.push(prompt);
  }, async () => active, async () => {}, () => 'status', () => false, '.');
const human = (content, author = guest, extra = {}) => message(content, {
  guildId: guild, author, attachments: new Set(), channel: { send: async text => { controls.push(text); } },
  react: async () => {}, reply: async () => assert.fail('unexpected reply'), ...extra
});
await receiveHuman(human('Ordinary guest chat'));
await receiveHuman(human(`<@${peer}> Try the other bot`));
await receiveHuman(human(`${mention} An unbound channel`, guest, { channelId: peer }));
await receiveHuman(human(`${mention} /connect`));
await receiveHuman(human(`${mention} /status`));
assert.deepEqual(controls, []);
assert.deepEqual(handled, []);
await receiveHuman(human(`${mention} Review this`));
await receiveHuman(human(`${mention} Review this`));
await receiveHuman(human(`${mention} Owner prompt`, configuredOwner, { id: '1000000000000000008' }));
await receiveHuman(human(`${mention} /connect`, configuredOwner));
assert.deepEqual(handled, [`Discord chat from "collaborator" (user ID ${stranger}):\nReview this`, 'Owner prompt']);
assert.deepEqual(controls, ['connect']);

console.log('Leading mentions, guest identity and owner-only controls, bot routing, deduplication, and draft guards passed.');
