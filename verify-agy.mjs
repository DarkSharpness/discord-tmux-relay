import assert from 'node:assert/strict';
import {chatMessage} from './chat.mjs';
import {timestamp} from './follow.mjs';
import {findInputArea} from './input-area.mjs';
import {prepareInputReplacement,isInputPlaceholder} from './replace-input.mjs';
import {inputBlockReason} from './terminal.mjs';
import {parseApproval} from './approvals.mjs';

// Screens are trimmed from agy 1.5.20 captures: transcript entries use short rules,
// the live composer sits between two full-width rules.
const short='─'.repeat(60),wide='─'.repeat(200);
const history=`${short}\n> Reply with exactly the word: pong\n  pong\n`;
const composer=draft=>`${history}${wide}\n> ${draft.split('\n').join('\n  ')}\n${wide}\n? for shortcuts                    auto · Gemini 4 Neon · medium\n`;
const dialog=`${history}● Ran (touch approval-probe.txt) (ctrl+o to expand)
Command
${wide}
Requesting permission for:
   touch approval-probe.txt
Run this command?
> 1. Yes, run command
  2. Yes, and always allow in this conversation for commands that start with 'touch'
  3. Yes, and always allow for commands that start with 'touch' (Persist to settings.json)
  4. No, cancel
  ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command
esc to cancel                                                                    Gemini 4 Neon · medium
`;

// 1. Transcript: typed input and model text only, keyed by step.
const user={step_index:0,source:'USER_EXPLICIT',type:'USER_INPUT',status:'DONE',created_at:'2026-11-29T20:40:05Z',
 content:'<USER_REQUEST>\nDiscord chat from "t" (user ID 1):\nhello\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: x.\n</ADDITIONAL_METADATA>'};
assert.deepEqual(chatMessage(user,'agy'),{role:'user',text:'Discord chat from "t" (user ID 1):\nhello',id:'step:0'});
assert.deepEqual(chatMessage({step_index:1,source:'MODEL',type:'PLANNER_RESPONSE',status:'DONE',content:'pong'},'agy'),{role:'assistant',text:'pong',id:'step:1'});
assert.equal(chatMessage({step_index:2,source:'MODEL',type:'PLANNER_RESPONSE',status:'DONE',content:'',tool_calls:[{name:'run_command'}],thinking:'x'},'agy'),null,'tool-call-only step is not a reply');
assert.equal(chatMessage({step_index:3,source:'MODEL',type:'GENERIC',status:'DONE',content:'tool output'},'agy'),null);
assert.equal(chatMessage({step_index:4,source:'MODEL',type:'PLANNER_RESPONSE',status:'RUNNING',content:'partial'},'agy'),null);
assert.equal(chatMessage({step_index:5,source:'SYSTEM',type:'SYSTEM_MESSAGE',status:'DONE',content:'sys'},'agy'),null);
assert.equal(timestamp(user),Date.parse('2026-11-29T20:40:05Z'));

// 2. Composer: the full-width box, never a transcript entry; hidden while a dialog is open.
assert.deepEqual(findInputArea(composer(''),'agy'),{index:4,draft:'',lineCount:1,framed:true});
const multi=findInputArea(composer('line one\nline two'),'agy');assert.equal(multi.draft,'line one\n  line two');assert.equal(multi.lineCount,2);
assert.equal(findInputArea(dialog,'agy'),null);
assert.match(inputBlockReason(dialog,'agy'),/No supported model input prompt/);
assert.equal(inputBlockReason(composer(''),'agy'),null);
assert.match(inputBlockReason(composer('draft'),'agy'),/draft/);
for(const p of ['Auto mode: edits & safe commands auto-approved (shift+tab to cycle)','Plan mode: research & plan only (shift+tab to cycle)','Accept-edits mode: file edits auto-approved (shift+tab to cycle)']){
 assert.equal(isInputPlaceholder(p),true,p);assert.equal(inputBlockReason(composer(p),'agy'),null,p);
}
assert.equal(isInputPlaceholder('Auto mode: please do this'),false);

// 3. Clearing: agy keys only (C-k approves a subagent, C-d exits); one line per pass, bottom-up.
// Model of the agy 1.5.20 editor: Down stops at the last line, C-u clears to line start,
// BSpace at a line start joins it to the previous line and does nothing at buffer start.
async function clear(draft,row){
 let lines=draft.split('\n'),y=row,x=lines[row].length;const keys=[];
 await prepareInputReplacement({agent:'agy',readScreen:async()=>composer(lines.join('\n')),checkScreen:(s,o)=>inputBlockReason(s,'agy',o),
  validate:async()=>{},guard:async()=>{},pause:async()=>{},sendKeys:async batch=>{for(const k of batch){keys.push(k);
   if(k==='Down')y=Math.min(y+1,lines.length-1),x=Math.min(x,lines[y].length);
   if(k==='C-e')x=lines[y].length;
   if(k==='C-u')lines[y]=lines[y].slice(x),x=0;
   if(k==='BSpace'){if(x>0)lines[y]=lines[y].slice(0,x-1)+lines[y].slice(x),x--;else if(y>0){x=lines[y-1].length;lines[y-1]+=lines[y];lines.splice(y,1);y--;}}
  }}});
 return {value:lines.join('\n'),keys};
}
for(const [draft,row] of [['old draft',0],['line one\nline two\nline three',0],['line one\nline two\nline three',1],['a\n\nc',2]]){
 const r=await clear(draft,row);assert.equal(r.value,'',JSON.stringify(draft));
 assert.ok(r.keys.every(k=>['Down','C-e','C-u','BSpace'].includes(k)),r.keys.join(' '));
}
assert.deepEqual((await clear('',0)).keys,[],'an empty composer needs no keys');

// 4. Approvals: one-time Yes/No only; persistent "always" options are never a button.
const p=parseApproval(dialog,'agy');
assert.equal(p.options[p.yes].label,'Yes, run command');assert.equal(p.options[p.no].label,'No, cancel');assert.equal(p.selected,0);
assert.equal(parseApproval(dialog,'claude'),null);
assert.equal(parseApproval(dialog.replace('1. Yes, run command','1. Yes, and always allow'),'agy'),null,'no one-time Yes: no card');
assert.equal(parseApproval(dialog.replace('4. No, cancel','4. No, and always deny'),'agy'),null,'no one-time No: no card');
assert.equal(parseApproval(dialog+'> quoted later text\n','agy'),null,'not the bottom dialog');
const edit=dialog.replace('Run this command?','Accept this file edit?').replace('Yes, run command','Yes, accept this change').replace('No, cancel','No, reject this change');
assert.ok(parseApproval(edit,'agy'));
console.log('PASS: Antigravity (agy) transcript steps, framed composer, placeholders, bottom-up clearing without C-k/C-d, one-time approval cards.');
