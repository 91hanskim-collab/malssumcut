import {FFmpeg} from './vendor/ffmpeg/index.js';
const core='https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/';
async function engine(progress){
  const ff=new FFmpeg(), urls=[];
  try{
    progress('영상 처리 도구를 내려받고 있어요.');
    const fetchBlob=async(name,type)=>{
      const r=await fetch(core+name);if(!r.ok)throw new Error('영상 처리 도구를 내려받지 못했어요.');
      const url=URL.createObjectURL(new Blob([await r.arrayBuffer()],{type}));urls.push(url);return url;
    };
    const [coreURL,wasmURL]=await Promise.all([fetchBlob('ffmpeg-core.js','text/javascript'),fetchBlob('ffmpeg-core.wasm','application/wasm')]);
    await ff.load({coreURL,wasmURL});
    return {ff,close(){ff.terminate();urls.forEach(u=>URL.revokeObjectURL(u))}};
  }catch(e){ff.terminate();urls.forEach(u=>URL.revokeObjectURL(u));throw e}
}
async function mount(ff,file){
  await ff.createDir('/source');
  const ok=await ff.mount('WORKERFS',{blobs:[{name:'input',data:file}]},'/source');
  if(!ok)throw new Error('이 브라우저에서 원본 영상을 열 수 없어요.');
}
const patterns={
  group_prayer:/(합심|통성|합동)\s*기도|(다 같이|다같이|함께).{0,12}기도(하겠습니다|드리겠습니다|합시다)/,
  benediction:/축도(로|를|하겠|해 주|하 )|축복의 기도(를|로)/,
  reading:/성경\s*봉독|성경을 봉독|본문을 봉독|성경을 함께 읽|(성경|본문).{0,15}(읽어 드리|읽겠습니다|봉독하)/,
  prayer:/(대표|교회|예배)\s*기도\s*(를|로)?\s*(하겠|드리|드립|인도|부탁)/,
  praise:/(찬양|찬송)(을|으로|하며)?\s*(함께|드리겠|드리며|드립|하겠|부르|시작)|(함께|다 같이|다같이).{0,12}(찬양|찬송).{0,8}(드리|부르|합시다)|찬양팀.{0,12}(찬양|인도)/,
  sermon:/(오늘|이 시간|이제|함께|우리에게).{0,24}(말씀을? (함께 )?(나누|살펴|전하|보겠)|말씀을? 선포)|(설교|말씀)\s*(을|을 함께)?\s*(시작하|전하|나누겠|선포하)|(오늘의|오늘 주신|오늘 주시는|우리에게 주시는)\s*말씀/
};
function suggest(cues,duration){
  const anchors=[],result=Object.fromEntries(Object.keys(patterns).map(k=>[k,[]]));
  for(const c of cues){
    for(const m of c.text.matchAll(/[^.!?。！？]+[.!?。！？]?/g)){
      const phrase=m[0].trim();if(!phrase)continue;
      const key=Object.keys(patterns).find(k=>patterns[k].test(phrase));
      if(key&&anchors.at(-1)?.key!==key){
        const span=c.end-c.start, len=Math.max(1,c.text.length);
        anchors.push({key,start:c.start+span*m.index/len,end:c.start+span*(m.index+m[0].length)/len,text:phrase});
      }
    }
  }
  anchors.forEach((a,i)=>{
    const next=anchors[i+1],start=Math.max(0,a.start-2),end=Math.min(duration,Math.max(a.end,next?next.start-1:(cues.at(-1)?.end||a.end)));
    if(end>start)result[a.key].push({start,end,evidence:a.text,method:'spoken_transition'});
  });
  return result;
}
export async function analyze(file,duration,progress=()=>{}){
  let resource,worker;
  try{
    resource=await engine(progress);const {ff}=resource;await mount(ff,file);
    worker=new Worker(new URL('./whisper-browser-worker.js',import.meta.url),{type:'module'});
    let serial=0;const pending=new Map();
    worker.onmessage=({data})=>{if(data.progress){progress(data.progress);return}const p=pending.get(data.id);if(!p)return;pending.delete(data.id);data.error?p.reject(new Error(data.error)):p.resolve(data.cues)};
    worker.onerror=()=>{for(const p of pending.values())p.reject(new Error('음성 분석 도구를 불러오지 못했어요.'));pending.clear()};
    const cues=[];
    for(let offset=0;offset<duration;offset+=300){
      progress('음성을 추출하고 있어요. '+Math.floor(offset/60)+'분 지점');
      const code=await ff.exec(['-ss',String(offset),'-t',String(Math.min(300,duration-offset)),'-i','/source/input','-vn','-ac','1','-ar','16000','-f','s16le','audio.pcm']);
      if(code!==0)throw new Error('영상에서 음성을 추출하지 못했어요.');
      const bytes=await ff.readFile('audio.pcm');await ff.deleteFile('audio.pcm');
      const raw=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),samples=new Float32Array(Math.floor(bytes.length/2));
      for(let i=0;i<samples.length;i++)samples[i]=raw.getInt16(i*2,true)/32768;
      if(!samples.length)continue;
      progress('Whisper가 음성을 분석하고 있어요. 첫 실행은 오래 걸릴 수 있어요.');
      const id=++serial;
      const part=await new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});worker.postMessage({id,samples},[samples.buffer])});
      for(const c of part){const start=offset+c.start,end=Math.min(duration,offset+c.end);if(end>start&&c.text)cues.push({start,end,text:c.text})}
    }
    return {duration,cues,candidates:suggest(cues,duration)};
  }finally{worker?.terminate();resource?.close()}
}
export async function render(file,ranges,onProgress=()=>{},options={}){
  let resource;
  try{
    resource=await engine(()=>onProgress(0));const {ff}=resource;await mount(ff,file);
    const {mapCaptions,writeCaptionSequence,writeTemplate}=await import('./production-render.js');
    const captions=mapCaptions(options.captions||[],ranges);
    const total=ranges.reduce((sum,r)=>sum+r.end-r.start,0);
    const args=['-i','/source/input'];
    let input=1, captionInput=null, templateInput=null;
    if(captions.length){
      await writeCaptionSequence(ff,captions,total);
      captionInput=input++;args.push('-f','concat','-safe','0','-i','captions.txt');
    }
    const width=Math.max(2,Math.floor((options.width||1920)/2)*2);
    const height=Math.max(2,Math.floor((options.height||1080)/2)*2);
    if(options.template){
      await writeTemplate(ff,options.template,width,height);
      templateInput=input++;args.push('-i','template.png');
    }
    ff.on('progress',({progress})=>onProgress(Math.max(0,Math.min(1,progress||0))));
    const filters=[];
    ranges.forEach(({start,end},i)=>{
      filters.push(`[0:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2[v${i}]`);
      filters.push(`[0:a]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[a${i}]`);
    });
    const inputs=ranges.map((_,i)=>`[v${i}][a${i}]`).join('');
    filters.push(`${inputs}concat=n=${ranges.length}:v=1:a=1[vbase][abase]`);
    let videoLabel='vbase';
    if(captionInput!==null){
      filters.push(`[${captionInput}:v]format=rgba,scale=${width}:-2[caption]`);
      filters.push(`[${videoLabel}][caption]overlay=0:H-h-${Math.round(width*.025)}:eof_action=pass[vcap]`);
      videoLabel='vcap';
    }
    if(templateInput!==null){
      filters.push(`[${templateInput}:v]format=rgba,scale=${width}:${height}[template]`);
      filters.push(`[${videoLabel}][template]overlay=0:0:enable='lt(t,5)'[vtemplate]`);
      videoLabel='vtemplate';
    }
    if(options.enhanceAudio)filters.push('[abase]highpass=f=80,afftdn=nf=-25,equalizer=f=2500:t=q:w=1:g=2,alimiter=limit=0.95[aout]');
    else filters.push('[abase]anull[aout]');
    let code=await ff.exec([...args,'-filter_complex',filters.join(';'),'-map',`[${videoLabel}]`,'-map','[aout]','-c:v','libx264','-preset','ultrafast','-crf','25','-c:a','aac','-movflags','+faststart','output.mp4']);
    if(code!==0)throw new Error('영상 편집에 실패했어요. 원본 오디오와 기기 메모리를 확인하고 보정 설정을 조정해 주세요.');
    const data=await ff.readFile('output.mp4');onProgress(1);return new Blob([data],{type:'video/mp4'});
  }finally{resource?.close()}
}
