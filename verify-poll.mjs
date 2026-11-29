import assert from 'node:assert/strict';
import {mkdtemp,writeFile,appendFile,readFile,stat,open,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {chatMessage,chunks} from './chat.mjs';
import {timestamp} from './follow.mjs';
import {plainFileLinks} from './format.mjs';
const source=await readFile(new URL('./bridge.mjs',import.meta.url),'utf8');
const code=source.slice(source.indexOf('async function poll('),source.indexOf('let polling=false'));
const factory=new Function('state','validateTarget','stat','open','chatMessage','hash','client','post','save','timestamp','plainFileLinks',code+';return poll;');
const build=(...args)=>factory(...args,plainFileLinks);
const hash=s=>createHash('sha256').update(typeof s==='string'?s.trim():s).digest('hex');
const dir=await mkdtemp(join(tmpdir(),'relay-output-test-')),file=join(dir,'log.jsonl');
try{
 await writeFile(file,'');const ino=(await stat(file)).ino;
 const state={test:{offset:0,ino,seen:[],inputs:[{hash:hash('我从 Discord 发来的消息')}]}},sent=[],numbers=[];let failNext=false;
 const poll=build(state,async()=>{},stat,open,chatMessage,hash,{channels:{fetch:async()=>({})}},async(_c,text,number)=>{if(failNext){failNext=false;throw Error('send fixture failed');}sent.push(...chunks(text));numbers.push(number);},async()=>{},timestamp);
 const b={channel:'test',target:{agent:'claude'},log:file};
 const record=(type,content,uuid)=>JSON.stringify({type,uuid,message:{content}})+'\n';
 const long='这是完整回复😀\n'.repeat(600);
 await appendFile(file,record('user','我从 Discord 发来的消息','u1')+record('user','<task-notification>内部信息</task-notification>','n1')+record('assistant',long,'a1'));
 await poll(b);assert.equal(sent.join(''),long);const count=sent.length;
 await poll(b);assert.equal(sent.length,count);
 const next=record('assistant','后续中文回复','a2'),bytes=Buffer.from(next),split=bytes.indexOf(Buffer.from('中文'))+1;
 await appendFile(file,bytes.subarray(0,split));await poll(b);assert.equal(sent.length,count);
 await appendFile(file,bytes.subarray(split));await poll(b);assert.equal(sent.at(-1),'后续中文回复');
 await appendFile(file,record('assistant','后续中文回复','a2'));await poll(b);assert.equal(sent.length,count+1);
 assert.deepEqual(numbers,[1,2]);
 await appendFile(file,record('assistant','Retry example','a3'));failNext=true;
 await assert.rejects(()=>poll(b),/send fixture failed/);assert.equal(state.test.pendingReply.number,3);
 await poll(b);assert.deepEqual(numbers,[1,2,3]);assert.equal(state.test.pendingReply,undefined);
 // A pending reply left by a failed checkpoint must checkpoint again before
 // delivery, and a failure after delivery must not resend that reply in-process.
 const delivered=[],recoveryState={test:{offset:(await stat(file)).size,ino,seen:[],inputs:[]}};
 let diskFull=true,failAfterPost=false;
 const recoveryPoll=build(recoveryState,async()=>{},stat,open,chatMessage,hash,{channels:{fetch:async()=>({})}},async(_c,text)=>{delivered.push(text);if(failAfterPost){failAfterPost=false;diskFull=true;}},async()=>{if(diskFull)throw Object.assign(Error('disk full'),{code:'ENOSPC'});},timestamp);
 await appendFile(file,record('assistant','Checkpoint retry','a4'));
 await assert.rejects(()=>recoveryPoll(b),/disk full/);await assert.rejects(()=>recoveryPoll(b),/disk full/);assert.deepEqual(delivered,[]);
 diskFull=false;await recoveryPoll(b);assert.deepEqual(delivered,['Checkpoint retry']);
 await appendFile(file,record('assistant','Delivered before checkpoint failure','a5'));failAfterPost=true;
 await assert.rejects(()=>recoveryPoll(b),/disk full/);assert.equal(delivered.length,2);
 diskFull=false;await recoveryPoll(b);assert.equal(delivered.length,2);
 console.log('PASS: full long reply delivered, Discord input not echoed, internal notifications omitted, no replay after cursor checkpoint, split UTF-8 record preserved, duplicate record suppressed.');
}finally{await rm(dir,{recursive:true});}
