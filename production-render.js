// Captions use source timestamps in the editor and output timestamps in the finished clip.
export function mapCaptions(cues, ranges) {
  const result = [];
  let offset = 0;
  for (const {start, end} of [...ranges].sort((a,b)=>a.start-b.start)) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    for (const cue of [...cues].sort((a,b)=>a.start-b.start)) {
      if (!Number.isFinite(cue.start) || !Number.isFinite(cue.end) || !cue.text?.trim()) continue;
      const a = Math.max(start, cue.start), b = Math.min(end, cue.end);
      if (b > a) result.push({start:offset+a-start, end:offset+b-start, text:cue.text.trim()});
    }
    offset += end-start;
  }
  return result;
}
function stamp(t) {
  const n = Math.max(0,Math.round(t*1000)), ms=n%1000, seconds=Math.floor(n/1000);
  return [Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60]
    .map(v=>String(v).padStart(2,'0')).join(':')+','+String(ms).padStart(3,'0');
}
export function toSrt(cues) {
  return cues.map((c,i)=>`${i+1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}`).join('\n\n')+'\n';
}
function canvas(w,h) {
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}
function wrap(ctx,text,maxWidth) {
  const lines=[];let line='';
  for (const char of Array.from(text.replace(/\s+/g,' ').trim())) {
    if (line && ctx.measureText(line+char).width>maxWidth) {lines.push(line.trim());line='';}
    line+=char;
  }
  if(line.trim())lines.push(line.trim());
  return lines;
}
function captionImage(text) {
  const c=canvas(960,176), ctx=c.getContext('2d');
  let size=36, lines;
  do {
    ctx.font=`600 ${size}px -apple-system, BlinkMacSystemFont, "Noto Sans KR", sans-serif`;
    lines=wrap(ctx,text,860);
    if(lines.length*size*1.2<=154 || size<=18)break;
    size-=2;
  } while(true);
  const height=Math.min(172,lines.length*size*1.2+16), y=176-height;
  ctx.fillStyle='rgba(12,20,16,0.78)';ctx.fillRect(20,y,920,height);
  ctx.fillStyle='#fff';ctx.textAlign='center';ctx.textBaseline='middle';
  lines.forEach((line,i)=>ctx.fillText(line,480,y+8+size*.6+i*size*1.2,880));
  return c;
}
function templateImage(template,width,height) {
  const w=960,h=Math.max(240,Math.round(w*height/width)), c=canvas(w,Math.min(1920,h)), ctx=c.getContext('2d');
  const navy=template.style==='navy', bg=navy?'#172f48':'#174b32', accent='#d2a333';
  const pad=42, top=36, boxHeight=template.speaker?166:136;
  ctx.fillStyle=bg;ctx.fillRect(pad,top,w-pad*2,boxHeight);
  ctx.fillStyle=accent;ctx.fillRect(pad,top,7,boxHeight);
  ctx.textAlign='left';ctx.textBaseline='top';ctx.fillStyle='#f0cb68';
  ctx.font='600 23px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(template.church||'교회 예배',pad+27,top+15,820);
  ctx.fillStyle='#fff';ctx.font='700 38px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(template.title,pad+27,top+48,820);
  if(template.speaker){ctx.font='400 22px -apple-system, BlinkMacSystemFont, sans-serif';ctx.fillText(template.speaker,pad+27,top+105,820);}
  return c;
}
async function writeCanvas(ff,name,c) {
  const blob=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(new Error('화면 이미지를 만들지 못했어요.')),'image/png'));
  await ff.writeFile(name,new Uint8Array(await blob.arrayBuffer()));
}
// A PNG sequence with durations lets FFmpeg place captions on the output timeline.
export async function writeCaptionSequence(ff,cues,total) {
  const blank=canvas(960,176);
  await writeCanvas(ff,'caption-blank.png',blank);
  const entries=[];let cursor=0, index=0;
  function add(name,seconds) {if(seconds>0.001)entries.push(`file '${name}'\nduration ${seconds.toFixed(3)}`);}
  for(const cue of cues) {
    const start=Math.max(cursor,cue.start), end=Math.min(total,cue.end);
    if(end<=start)continue;
    if(start>cursor)add('caption-blank.png',start-cursor);
    const name=`caption-${index++}.png`;
    await writeCanvas(ff,name,captionImage(cue.text));
    add(name,end-start);cursor=end;
  }
  if(cursor<total)add('caption-blank.png',total-cursor);
  entries.push("file 'caption-blank.png'");
  await ff.writeFile('captions.txt',new TextEncoder().encode(entries.join('\n')+'\n'));
}
export async function writeTemplate(ff,template,width,height) {
  await writeCanvas(ff,'template.png',templateImage(template,width||1920,height||1080));
}
