// Claude uses the same prompt marker in its composer and background-agent list.
// Prefer the composer bounded by horizontal rules, not the last marker on screen.
export function modalEvidence(text,agent,{composerFocused=false}={}){
 const input=findInputArea(text,agent),lines=text.split('\n');
 // Only a stable visible caret in the main Claude composer proves that text
 // above it is conversation output, rather than the current selection dialog.
 const scoped=agent==='claude'&&composerFocused&&input?.framed&&!claudeInputContext(text);
 const start=scoped?input.index+input.lineCount+1:0;
 const rules=[['close-viewer',/esc (?:to )?close|escape (?:to )?close|enter copy/i],['confirm-selection',/enter to (?:confirm|select)/i],['approval-question',/Do you want to proceed/i],['approval-choice',/Allow .*(?:once|always)/i]];
 for(let row=start;row<lines.length;row++)for(const [rule,pattern] of rules){
  if(pattern.test(lines[row]))return {row,region:scoped?'composer-footer':'screen',rule,excerpt:lines[row].slice(0,240)};
 }
 return null;
}
export function claudeInputContext(text){
 const input=findInputArea(text,'claude');
 if(!input?.framed)return null;
 const footer=text.split('\n').slice(input.index+input.lineCount+1);
 // Inspect only the real composer/footer, never quoted conversation text.
 if(footer.some(line=>/^\s*(?:↑\/↓ to select|Enter to view\s*·\s*x to stop)(?:\s|$)/.test(line)))return 'agent-picker';
 if(/^Message @[^\n]+(?:…|\.\.\.)$/.test(input.draft)||footer.some(line=>/^\s*●\s+(?!main(?:\s|$))\S+/.test(line)))return 'subagent';
 return null;
}
export function findInputArea(text,agent){
 const lines=text.split('\n');
 if(agent==='agy'){
  // agy frames its composer with two full-width rules; transcript entries above
  // it use shorter rules, so equal-length rules identify the live composer.
  const rule=line=>/^─{6,}$/.test((line||'').trimEnd());
  const boxes=[];
  lines.forEach((line,index)=>{
   if(!/^>(?:[\s\u00a0]|$)/.test(line)||!rule(lines[index-1]))return;
   const end=lines.findIndex((l,i)=>i>index&&rule(l));
   if(end<0||lines[end].trimEnd().length!==lines[index-1].trimEnd().length)return;
   const body=[line.slice(1),...lines.slice(index+1,end)];
   boxes.push({index,draft:body.join('\n').trim(),lineCount:body.length,framed:true});
  });
  return boxes.at(-1)||null;
 }
 const marker=agent==='claude'?/^❯(?:[\s\u00a0]|$)/:/^›(?:[\s\u00a0]|$)/;
 const candidates=lines.map((line,index)=>({line,index})).filter(x=>marker.test(x.line));
 if(agent==='claude'){
  const rule=line=>/^[─━-]{6,}/.test((line||'').trim());
  const boxes=[];
  for(const candidate of candidates){
   if(!rule(lines[candidate.index-1]))continue;
   const end=lines.findIndex((line,index)=>index>candidate.index&&rule(line));
   if(end<0)continue;
   const body=[candidate.line.slice(1),...lines.slice(candidate.index+1,end)];
   boxes.push({index:candidate.index,draft:body.join('\n').trim(),lineCount:body.length,framed:true});
  }
  if(boxes.length)return boxes.at(-1);
  // Unknown/multi-marker layouts are ambiguous: never guess from agent names.
  if(candidates.length!==1)return null;
 }
 const prompt=candidates.at(-1);
 return prompt?{index:prompt.index,draft:prompt.line.slice(1).trim(),lineCount:1,framed:false}:null;
}
