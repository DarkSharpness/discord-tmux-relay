import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const src=await readFile(new URL('./bridge.mjs',import.meta.url),'utf8');
const block=src.slice(src.indexOf('const inGuild='),src.indexOf('async function handleMessage'));
const make=cfg=>{const sent=[];const client={user:{id:'bot1'}};const f=new Function('cfg','client',block+';return {inGuild,botTurnAllowed,botStreaks};')(cfg,client);return {...f,sent};};

// Default: only the configured server. allowAll: any server, never DMs.
let m=make({guild:'g1'});
assert.equal(m.inGuild('g1'),true);assert.equal(m.inGuild('g2'),false);assert.equal(m.inGuild(null),false);
m=make({guild:'g1',allowAll:true});
assert.equal(m.inGuild('g2'),true);assert.equal(m.inGuild(null),false);

// Bot turns: pause after the limit, notify once, reset when a human addresses the bot.
const notices=[];const msg={channelId:'c',channel:{send:async p=>{notices.push(p);}}};
m=make({guild:'g1',maxBotTurns:3});
assert.deepEqual([1,2,3,4,5].map(()=>m.botTurnAllowed(msg)),[true,true,true,false,false]);
await new Promise(r=>setTimeout(r,0));assert.equal(notices.length,1);
m.botStreaks.delete('c');assert.equal(m.botTurnAllowed(msg),true);
m=make({guild:'g1'});assert.equal(Array.from({length:9},()=>m.botTurnAllowed(msg)).filter(Boolean).length,8,'default limit is 8');

// Wiring: the streak resets on human-addressed input; interactions and commands follow inGuild.
assert.match(src,/if\(text===null\)return;\n  botStreaks\.delete\(message\.channelId\);/);
assert.match(src,/if\(i\.user\?\.id!==cfg\.owner\|\|!inGuild\(i\.guildId\)\)return;/);
assert.match(src,/client\.on\('guildCreate'/);
console.log('PASS: allowAll serves any server (not DMs), default stays on cfg.guild; bot-to-bot turns pause at maxBotTurns (default 8) and reset on human input.');
