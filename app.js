const fileInput = document.querySelector('#file-input');
const dropZone = document.querySelector('#drop-zone');
const uploadCard = document.querySelector('#upload-card');
const editor = document.querySelector('#editor');
const video = document.querySelector('#video');
const startInput = document.querySelector('#start-time');
const endInput = document.querySelector('#end-time');
const toast = document.querySelector('#toast');
const selection = document.querySelector('#selection');
const playhead = document.querySelector('#playhead');
let currentFile = null;
let objectUrl = null;
let duration = 0;
let toastTimer;
let accessToken = '';
let tokenExpiresAt = 0;
let tokenClient = null;
let authScriptPromise = null;
let uploadInProgress = false;
let transcriptCues = [];
let currentTranscriptName = '';
let pendingDraftRange = null;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
function fmt(seconds) {
  seconds = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = seconds % 60;
  return h ? `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}` : `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}
function parseTime(value) {
  const pieces = value.trim().split(':').map(Number);
  if (!pieces.length || pieces.some(n => !Number.isFinite(n) || n < 0)) return NaN;
  return pieces.reduce((total, n) => total * 60 + n, 0);
}
function showToast(message) {
  toast.textContent = message; toast.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.add('hidden'), 2600);
}
function setSteps() {
  document.querySelector('#step-two').classList.add('current');
  document.querySelector('#step-three').classList.add('current');
  document.querySelector('#step-four').classList.add('current');
}
function getRange() {
  return { start: parseTime(startInput.value), end: parseTime(endInput.value) };
}
function updateRange() {
  if (!duration) return;
  const {start,end}=getRange();
  const ranges=getCombinedRanges();
  const error=combinedRangeError(ranges);
  const a=Number.isFinite(start)?clamp(start/duration*100,0,100):0;
  const b=Number.isFinite(end)?clamp(end/duration*100,0,100):0;
  selection.style.left=`${Math.min(a,b)}%`;selection.style.right=`${100-Math.max(a,b)}%`;
  const total=ranges.reduce((sum,r)=>sum+(r.end>r.start?r.end-r.start:0),0);
  document.querySelector('#selected-duration').textContent=error?'—':fmt(total);
  document.querySelector('#duration-pill').textContent=error?'구간 시간을 확인해 주세요':`합친 길이 ${fmt(total)}`;
  document.querySelector('#export-btn').disabled=!!error;
  document.querySelector('#upload-youtube').disabled=!!error||!accessToken||uploadInProgress;
  document.querySelector('#timeline-label').textContent=Number.isFinite(start)&&Number.isFinite(end)?`${fmt(start)} — ${fmt(end)}`:'시간을 확인해 주세요';
  const warning=document.querySelector('#combined-warning');
  warning.textContent=error;warning.classList.toggle('hidden',!error);
  updateSelectionSummary();
}
function seek(time) { video.currentTime = clamp(time, 0, duration || 0); }
function setFile(file) {
  if (!file || !file.type.startsWith('video/')) { showToast('영상 파일을 선택해 주세요.'); return; }
  if (file.size > 2 * 1024 * 1024 * 1024) { showToast('파일 크기는 2GB까지 지원해요.'); return; }
  currentFile = file;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(file);
  video.src = objectUrl; video.load();
  uploadCard.classList.add('hidden'); editor.classList.remove('hidden');
  document.querySelector('#file-name').textContent = file.name;
  document.querySelector('#file-meta').textContent = `${(file.size / (1024*1024)).toFixed(1)} MB · 정보 확인 중…`;
  document.querySelector('#duration-pill').textContent = '영상 정보를 확인하는 중';
  setSteps();
}
fileInput.addEventListener('change', e => setFile(e.target.files[0]));
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
document.querySelector('#change-video').addEventListener('click', () => fileInput.click());
['dragenter','dragover'].forEach(type => uploadCard.addEventListener(type, e => { e.preventDefault(); uploadCard.classList.add('dragging'); }));
['dragleave','drop'].forEach(type => uploadCard.addEventListener(type, e => { e.preventDefault(); uploadCard.classList.remove('dragging'); }));
uploadCard.addEventListener('drop', e => setFile(e.dataTransfer.files[0]));
video.addEventListener('loadedmetadata', () => {
  duration = video.duration;
  if (!Number.isFinite(duration)) { showToast('이 영상의 길이를 읽지 못했어요.'); return; }
  if(pendingDraftRange&&(!pendingDraftRange.fileName||pendingDraftRange.fileName===currentFile.name)&&pendingDraftRange.end>pendingDraftRange.start&&pendingDraftRange.end<=duration){startInput.value=fmt(pendingDraftRange.start);endInput.value=fmt(pendingDraftRange.end)}else{startInput.value=fmt(0);endInput.value=fmt(duration)}
  pendingDraftRange=null;
  document.querySelector('#file-meta').textContent = `${(currentFile.size / (1024*1024)).toFixed(1)} MB · ${fmt(duration)}`;
  document.querySelector('#duration-pill').textContent = `영상 길이 ${fmt(duration)}`;
  document.querySelector('#mid-tick').textContent = fmt(duration/2);
  document.querySelector('#end-tick').textContent = fmt(duration);
  updateRange();
});
video.addEventListener('error', () => document.querySelector('#video-empty').classList.remove('hidden'));
startInput.addEventListener('input', updateRange); endInput.addEventListener('input', updateRange);
startInput.addEventListener('change', updateRange); endInput.addEventListener('change', updateRange);
startInput.addEventListener('blur', () => { const n=parseTime(startInput.value); if (Number.isFinite(n)) startInput.value=fmt(n); updateRange(); });
endInput.addEventListener('blur', () => { const n=parseTime(endInput.value); if (Number.isFinite(n)) endInput.value=fmt(n); updateRange(); });
document.querySelector('#preview-clip').addEventListener('click', async () => {
  const ranges=getCombinedRanges(), error=combinedRangeError(ranges);
  if(error)return showToast(error);
  const options=window.getProductionOptions?.()||{};
  const needsRender=options.enhanceAudio||options.captions?.some(c=>ranges.some(r=>c.end>r.start&&c.start<r.end))||options.template;
  if(needsRender){
    video.pause();video.ontimeupdate=null;video.onended=null;
    return window.previewProductionClip();
  }
  video.ontimeupdate=null;video.pause();
  let index=0,transition=false;
  const advance=async()=>{
    if(transition)return;
    transition=true;
    try{
      video.pause();
      if(index>=ranges.length){video.ontimeupdate=null;video.onended=null;return}
      await waitForSeek(ranges[index].start);await video.play();
    }catch{video.ontimeupdate=null;video.onended=null;showToast('미리보기를 재생하지 못했어요.')}
    finally{transition=false}
  };
  video.ontimeupdate=()=>{
    if(!transition&&video.currentTime>=ranges[index].end){index++;advance()}
  };
  video.onended=()=>{if(!transition){index++;advance()}};
  await advance();
});
video.addEventListener('timeupdate', () => { if (duration) playhead.style.left = `${video.currentTime/duration*100}%`; });
document.querySelector('.timeline-track').addEventListener('click', e => {
  const rect=e.currentTarget.getBoundingClientRect(); seek((e.clientX-rect.left)/rect.width*duration);
});
let dragging=false;
playhead.addEventListener('pointerdown', e => { dragging=true; playhead.setPointerCapture(e.pointerId); e.stopPropagation(); });
playhead.addEventListener('pointermove', e => { if (!dragging) return; const r=playhead.parentElement.getBoundingClientRect(); seek((e.clientX-r.left)/r.width*duration); });
playhead.addEventListener('pointerup', () => dragging=false);
function waitForSeek(time) {
  return new Promise((resolve, reject) => {
    const target = clamp(time, 0, duration);
    if (Math.abs(video.currentTime - target) < .08) return resolve();
    const timer = setTimeout(() => { cleanup(); reject(new Error('영상 위치를 이동하지 못했어요.')); }, 10000);
    const cleanup = () => { clearTimeout(timer); video.removeEventListener('seeked', done); video.removeEventListener('error', fail); };
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error('영상을 읽지 못했어요.')); };
    video.addEventListener('seeked', done, { once: true });
    video.addEventListener('error', fail, { once: true });
    video.currentTime = target;
  });
}
async function createSelectedClip(onProgress=()=>{}) {
  const ranges=getCombinedRanges(),error=combinedRangeError(ranges);
  if(!currentFile||error)throw new Error(error||'영상을 먼저 선택해 주세요.');
  onProgress(0);
  const options=window.getProductionOptions?.()||{};
  if(window.APP_CONFIG?.browserProcessing||options.enhanceAudio||options.captions?.length||options.template){
    const {render}=await import('./browser-engine.js');
    return render(currentFile,ranges,onProgress,{...options,width:video.videoWidth,height:video.videoHeight});
  }
  const response=await fetch('/api/render',{method:'POST',headers:{
    'X-Malssumcut-Local':'1','Content-Type':'application/octet-stream',
    'X-Malssumcut-Ranges':JSON.stringify(ranges.map(({start,end})=>({start,end})))
  },body:currentFile});
  if(!response.ok){
    const data=await response.json().catch(()=>({}));
    throw new Error(data.error||'선택 구간을 합치지 못했어요.');
  }
  const blob=await response.blob();onProgress(1);return blob;
}
document.querySelector('#export-btn').addEventListener('click',async()=>{
  const error=combinedRangeError();
  if(!currentFile||error)return showToast(error||'영상을 먼저 선택해 주세요.');
  const status=document.querySelector('#export-status');status.classList.remove('hidden');
  const button=document.querySelector('#export-btn');button.disabled=true;
  const name=currentFile.name.replace(/\.[^.]+$/,'')+'_'+currentOrderName()+'.mp4';
  try{
    const handle='showSaveFilePicker' in window?await window.showSaveFilePicker({suggestedName:name,
      types:[{description:'MP4 video',accept:{'video/mp4':['.mp4']}}]}):null;
    status.textContent='선택 구간을 시간순으로 합치고 있어요. 영상 길이에 따라 시간이 걸릴 수 있어요.';
    const blob=await createSelectedClip();
    if(handle){const writable=await handle.createWritable();await writable.write(blob);await writable.close()}
    else{const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}
    window.MalssumMetrics?.track('export_completed');
    status.textContent='합친 영상을 저장했어요.';showToast('영상 저장을 완료했어요.');
  }catch(err){if(err.name!=='AbortError')status.textContent=err.message||'영상 저장에 실패했어요.';else status.classList.add('hidden')}
  finally{updateRange()}
});

function loadGoogleIdentity() {
  if(window.google?.accounts?.oauth2)return Promise.resolve();
  if(authScriptPromise)return authScriptPromise;
  authScriptPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.defer=true;
    script.onload=resolve;script.onerror=()=>reject(new Error('Google 로그인 기능을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'));
    document.head.appendChild(script);
  });
  return authScriptPromise;
}
function updateConnectedState(connected) {
  document.querySelector('#account-dot').classList.toggle('connected',connected);
  document.querySelector('#account-state').textContent=connected?'Google 계정 연결됨':'교회 YouTube 계정 연결 안 됨';
  document.querySelector('#account-detail').textContent=connected?'업로드할 교회 채널을 승인했는지 확인해 주세요.':'업로드를 위해 YouTube 권한 승인이 필요해요.';
  document.querySelector('#connect-youtube').textContent=connected?'계정 다시 연결':'계정 연결';
  updateRange();
}
function getGoogleToken() {
  return new Promise((resolve,reject)=>{
    if(!window.APP_CONFIG?.googleClientId) return reject(new Error('Google OAuth Client ID가 아직 설정되지 않았어요. README의 설정 안내를 확인해 주세요.'));
    loadGoogleIdentity().then(()=>{
      tokenClient=window.google.accounts.oauth2.initTokenClient({
        client_id:window.APP_CONFIG.googleClientId,
        scope:'https://www.googleapis.com/auth/youtube.upload',
        callback:response=>{
          if(response.error){accessToken='';tokenExpiresAt=0;updateConnectedState(false);reject(new Error(`Google 계정 인증에 실패했어요: ${response.error}`));return}
          accessToken=response.access_token;tokenExpiresAt=Date.now()+Number(response.expires_in||3600)*1000;updateConnectedState(true);resolve(accessToken);
        },
        error_callback:error=>reject(new Error(error?.message||'Google 인증 창을 열지 못했어요. 팝업 차단을 확인해 주세요.'))
      });
      tokenClient.requestAccessToken({prompt:'select_account'});
    }).catch(reject);
  });
}
document.querySelector('#connect-youtube').addEventListener('click',async()=>{
  try{await getGoogleToken();showToast('Google 계정이 연결됐어요.');}
  catch(err){document.querySelector('#account-detail').textContent=err.message;showToast(err.message)}
});
function startResumableUpload(token, blob, metadata, onProgress) {
  const mime=blob.type||'video/webm';
  return fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',{
    method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Length':String(blob.size),'X-Upload-Content-Type':mime},body:JSON.stringify(metadata)
  }).then(async response=>{
    if(!response.ok)throw new Error(`YouTube 업로드 세션을 만들지 못했어요 (${response.status}). Google Cloud API 설정과 계정 권한을 확인해 주세요.`);
    const uploadUrl=response.headers.get('Location')||response.headers.get('location');
    if(!uploadUrl)throw new Error('YouTube 업로드 주소를 받지 못했어요. 웹 앱에서 Google API 요청이 허용되는지 확인해 주세요.');
    return new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();xhr.open('PUT',uploadUrl);xhr.setRequestHeader('Authorization',`Bearer ${token}`);xhr.setRequestHeader('Content-Type',mime);
      xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(e.loaded/e.total)};
      xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300){try{resolve(JSON.parse(xhr.responseText))}catch{reject(new Error('YouTube 응답을 읽지 못했어요.'))}}else reject(new Error(`YouTube 영상 전송이 실패했어요 (${xhr.status}). Google 계정과 업로드 권한을 확인해 주세요.`))};
      xhr.onerror=()=>reject(new Error('YouTube로 전송하지 못했어요. 네트워크와 Google API 설정을 확인해 주세요.'));
      xhr.send(blob);
    });
  });
}
document.querySelector('#upload-youtube').addEventListener('click',async()=>{
  const title=document.querySelector('#youtube-title').value.trim();
  if(!title)return showToast('YouTube 영상 제목을 입력해 주세요.');
  if(!accessToken||Date.now()>tokenExpiresAt){
    try{await getGoogleToken()}catch(err){document.querySelector('#publish-note').textContent=err.message;showToast(err.message);return}
  }
  const progress=document.querySelector('#upload-progress');const status=document.querySelector('#upload-status');const percent=document.querySelector('#upload-percent');const fill=document.querySelector('#progress-fill');
  progress.classList.remove('hidden');document.querySelector('#uploaded-link').classList.add('hidden');uploadInProgress=true;updateRange();
  const setProgress=(value,label)=>{fill.style.width=`${Math.round(value*100)}%`;percent.textContent=`${Math.round(value*100)}%`;if(label)status.textContent=label};
  try{
    setProgress(0,currentOrderName()+' 구간 영상 만드는 중');
    const blob=await createSelectedClip(value=>setProgress(value*.35,currentOrderName()+' 구간 영상 만드는 중'));
    if(Date.now()>tokenExpiresAt)throw new Error('Google 인증이 만료됐어요. 계정을 다시 연결한 뒤 업로드해 주세요.');
    const metadata={snippet:{title,description:document.querySelector('#youtube-description').value.trim()},status:{privacyStatus:document.querySelector('#youtube-privacy').value}};
    setProgress(.35,'YouTube로 업로드하는 중');
    const result=await startResumableUpload(accessToken,blob,metadata,value=>setProgress(.35+value*.65,'YouTube로 업로드하는 중'));
    if(!result.id)throw new Error('YouTube에서 영상 ID를 받지 못했어요.');
    window.MalssumMetrics?.track('youtube_upload_completed');
    const link=document.querySelector('#uploaded-link');link.href=`https://youtu.be/${result.id}`;link.textContent='YouTube에서 영상 보기 ↗';link.classList.remove('hidden');
    setProgress(1,'YouTube 업로드 완료');document.querySelector('#step-four').classList.add('done');saveDraft();showToast(currentOrderName()+' 영상이 교회 YouTube 계정에 올라갔어요.');
  }catch(err){status.textContent='업로드를 완료하지 못했어요';document.querySelector('#publish-note').textContent=err.message;showToast(err.message)}
  finally{uploadInProgress=false;updateRange()}
});
document.querySelector('#youtube-title').addEventListener('input',e=>document.querySelector('#title-count').textContent=`${e.target.value.length} / 100`);
document.querySelector('#help-btn').addEventListener('click',()=>document.querySelector('#modal').classList.remove('hidden'));
document.querySelector('#modal-close').addEventListener('click',()=>document.querySelector('#modal').classList.add('hidden'));
document.querySelector('#modal-ok').addEventListener('click',()=>document.querySelector('#modal').classList.add('hidden'));
document.querySelector('#modal').addEventListener('click',e=>{if(e.target.id==='modal')e.currentTarget.classList.add('hidden')});
function parseTimestamp(value) {
  const [clock,fraction='0']=value.trim().replace(',', '.').split('.');const parts=clock.split(':');
  if((parts.length!==2&&parts.length!==3)||parts.some(part=>!/^\d+$/.test(part))||!/^\d{1,3}$/.test(fraction))return NaN;
  const hours=parts.length===3?Number(parts[0]):0,minutes=Number(parts[parts.length-2]),seconds=Number(parts[parts.length-1]),millis=Number(fraction.padEnd(3,'0'));
  return hours*3600+minutes*60+seconds+millis/1000;
}
function parseCaptionFile(raw) {
  const blocks=raw.replace(/^\uFEFF/,'').replace(/\r/g,'').split(/\n\s*\n/);const cues=[];
  for(const block of blocks){
    const lines=block.split('\n').map(line=>line.trim()).filter(Boolean);const timingIndex=lines.findIndex(line=>line.includes('-->'));
    if(timingIndex<0)continue;
    const times=lines[timingIndex].split('-->');const start=parseTimestamp(times[0]);const end=parseTimestamp((times[1]||'').trim().split(/\s+/)[0]);
    const text=lines.slice(timingIndex+1).join('\n').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim();
    if(Number.isFinite(start)&&Number.isFinite(end)&&end>start&&text)cues.push({start,end,text});
  }
  return cues.sort((a,b)=>a.start-b.start);
}
function renderTranscript() {
  const rows=document.querySelector('#transcript-rows');rows.replaceChildren();
  window.updateProductionCaptions?.();
  const search=document.querySelector('#transcript-search').value.trim().toLocaleLowerCase();
  const visible=transcriptCues.map((cue,index)=>({cue,index})).filter(({cue})=>!search||cue.text.toLocaleLowerCase().includes(search));
  visible.forEach(({cue,index})=>{
    const row=document.createElement('div');row.className='transcript-row';
    const time=document.createElement('button');time.className='cue-time';time.type='button';time.textContent=fmt(cue.start);time.title='영상에서 이 자막 위치로 이동';time.addEventListener('click',()=>seek(cue.start));
    const text=document.createElement('textarea');text.rows=1;text.value=cue.text;text.setAttribute('aria-label',`${fmt(cue.start)} 자막`);text.addEventListener('input',()=>{transcriptCues[index].text=text.value;document.querySelector('#transcript-info').textContent=`${transcriptCues.length}줄 · ${currentTranscriptName} · 수정됨`});
    const markStart=document.createElement('button');markStart.type='button';markStart.className='cue-mark';markStart.textContent='시작';markStart.title='이 자막 시각을 선택 구간 시작으로 지정';markStart.addEventListener('click',()=>{startInput.value=fmt(cue.start);updateRange();seek(cue.start)});
    const markEnd=document.createElement('button');markEnd.type='button';markEnd.className='cue-mark';markEnd.textContent='끝';markEnd.title='이 자막 시각을 선택 구간 끝으로 지정';markEnd.addEventListener('click',()=>{endInput.value=fmt(cue.end);updateRange();seek(cue.end)});
    row.append(time,text,markStart,markEnd);rows.append(row);
  });
  document.querySelector('#transcript-info').textContent=`자막 ${transcriptCues.length}줄${search?` · 검색 결과 ${visible.length}줄`:''} · ${currentTranscriptName}`;
  document.querySelector('#transcript-loaded').classList.toggle('hidden',transcriptCues.length===0);
  document.querySelector('#transcript-empty').classList.toggle('hidden',transcriptCues.length>0);
  document.querySelector('#download-srt').disabled=transcriptCues.length===0;
}
document.querySelector('#load-transcript').addEventListener('click',()=>document.querySelector('#transcript-file').click());
document.querySelector('#transcript-file').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  try{const parsed=parseCaptionFile(await file.text());if(!parsed.length)throw new Error('읽을 수 있는 자막이 없어요. SRT 또는 VTT 파일인지 확인해 주세요.');
    transcriptCues=parsed;currentTranscriptName=file.name;document.querySelector('#transcript-search').value='';renderTranscript();
    document.querySelector('#transcript-hint').textContent=`${parsed.length}줄의 자막을 불러왔어요. 문장을 클릭해 영상 위치로 이동하거나 시작·끝을 지정해 보세요.`;
    showToast('자막을 불러왔어요.');
  }catch(err){showToast(err.message)}finally{e.target.value=''}
});
document.querySelector('#transcript-search').addEventListener('input',renderTranscript);
document.querySelector('#suggest-from-transcript').addEventListener('click',()=>{
  const startPattern=/(오늘.{0,18}(말씀|본문)|함께.{0,18}말씀.{0,12}(나누|보)|말씀을.{0,12}나누겠|우리에게 주시는 말씀|오늘 주신 말씀|이 시간.{0,12}말씀)/;
  const endPattern=/(말씀을.{0,10}(맺|마치|정리)|설교를.{0,8}마치|이 말씀.{0,15}기도|함께 기도|기도하겠습니다|기도드리겠습니다|마무리 기도)/;
  const startCue=transcriptCues.find(c=>startPattern.test(c.text));
  const endCue=startCue&&transcriptCues.find(c=>c.start>=startCue.end&&endPattern.test(c.text));
  if(!startCue||!endCue){document.querySelector('#transcript-hint').textContent='도입 또는 마무리 표현을 뚜렷하게 찾지 못했어요. 자막 목록에서 시작·끝 버튼을 눌러 직접 지정해 주세요.';return showToast('자막에서 구간 단서를 충분히 찾지 못했어요.')}
  startInput.value=fmt(Math.max(0,startCue.start-1));endInput.value=fmt(Math.min(duration||endCue.end,endCue.end+2));updateRange();seek(parseTime(startInput.value));
  document.querySelector('#transcript-hint').textContent=`도입 표현(${fmt(startCue.start)})과 마무리 표현(${fmt(endCue.start)})을 찾았어요. 영상으로 확인해 주세요.`;
  document.querySelector('#analysis-hint').textContent='자막 표현을 바탕으로 만든 후보예요. 설교의 실제 시작과 끝을 미리보기로 확인해 주세요.';
  showToast('자막에서 설교 구간 후보를 제안했어요.');
});
document.querySelector('#download-srt').addEventListener('click',()=>{
  if(!transcriptCues.length)return;const stamp=t=>{const all=Math.round(t*1000),ms=all%1000,seconds=Math.floor(all/1000);return `${String(Math.floor(seconds/3600)).padStart(2,'0')}:${String(Math.floor(seconds%3600/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')},${String(ms).padStart(3,'0')}`};
  const body=transcriptCues.map((c,i)=>`${i+1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}`).join('\n\n');
  const url=URL.createObjectURL(new Blob([body],{type:'application/x-subrip;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`${currentTranscriptName.replace(/\.(srt|vtt)$/i,'')||'sermon'}_수정.srt`;a.click();URL.revokeObjectURL(url);
});
document.querySelector('#generate-metadata').addEventListener('click',()=>{
  const topic=document.querySelector('#sermon-topic').value.trim();const speaker=document.querySelector('#sermon-speaker').value.trim();const passage=document.querySelector('#sermon-passage').value.trim();const date=document.querySelector('#service-date').value;
  const titleParts=[topic||('주일예배 '+currentOrderName()),passage,speaker].filter(Boolean);document.querySelector('#youtube-title').value=titleParts.join(' | ').slice(0,100);document.querySelector('#title-count').textContent=`${document.querySelector('#youtube-title').value.length} / 100`;
  const lines=[];if(speaker)lines.push(`설교: ${speaker}`);if(passage)lines.push(`본문: ${passage}`);if(date)lines.push(`예배 날짜: ${new Date(`${date}T00:00:00`).toLocaleDateString('ko-KR')}`);getCombinedRanges().filter(r=>r.end>r.start).forEach(r=>lines.push(`${orderNames[r.key]} 영상: ${fmt(r.start)}–${fmt(r.end)}`));
  document.querySelector('#youtube-description').value=lines.join('\n');showToast('입력한 정보로 게시 초안을 만들었어요.');
});
function getSavedDrafts(){try{return JSON.parse(localStorage.getItem('malssumcut-drafts')||'[]')}catch{return []}}
function saveDraft(){
  const {start,end}=getRange();const draft={orders:[...selectedOrders],activeOrder,orderRanges:Object.fromEntries(getCombinedRanges().map(({key,start,end})=>[key,{start,end}])),id:crypto.randomUUID?crypto.randomUUID():String(Date.now()),savedAt:new Date().toISOString(),fileName:currentFile?.name||'',duration,title:document.querySelector('#youtube-title').value,description:document.querySelector('#youtube-description').value,topic:document.querySelector('#sermon-topic').value,speaker:document.querySelector('#sermon-speaker').value,passage:document.querySelector('#sermon-passage').value,date:document.querySelector('#service-date').value,privacy:document.querySelector('#youtube-privacy').value,start:Number.isFinite(start)?start:0,end:Number.isFinite(end)?end:0,transcriptName:currentTranscriptName,cues:transcriptCues};
  try{const drafts=getSavedDrafts();drafts.unshift(draft);localStorage.setItem('malssumcut-drafts',JSON.stringify(drafts.slice(0,30)));showToast('이 브라우저에 작업을 저장했어요.');return draft.id}catch{showToast('저장 공간이 부족해요. 자막 파일을 줄여 다시 시도해 주세요.');return null}
}
document.querySelector('#save-draft').addEventListener('click',saveDraft);
function renderDrafts(){
  const list=document.querySelector('#archive-list');list.replaceChildren();const drafts=getSavedDrafts();
  if(!drafts.length){const empty=document.createElement('div');empty.className='archive-empty';empty.textContent='아직 저장한 작업이 없어요.';list.append(empty);return}
  drafts.forEach(d=>{const row=document.createElement('div');row.className='archive-row';const info=document.createElement('div');info.className='archive-info';const title=document.createElement('strong');title.textContent=d.title||d.topic||d.fileName||'이름 없는 설교 작업';const meta=document.createElement('small');meta.textContent=`${new Date(d.savedAt).toLocaleDateString('ko-KR')} · ${d.fileName||'영상 미연결'} · ${d.cues?.length||0}줄 자막`;info.append(title,meta);const load=document.createElement('button');load.className='archive-load';load.type='button';load.textContent='열기';load.addEventListener('click',()=>loadDraft(d));const remove=document.createElement('button');remove.className='archive-delete';remove.type='button';remove.textContent='삭제';remove.setAttribute('aria-label',`${title.textContent} 작업 삭제`);remove.addEventListener('click',()=>{try{localStorage.setItem('malssumcut-drafts',JSON.stringify(getSavedDrafts().filter(x=>x.id!==d.id)));renderDrafts()}catch{}});row.append(info,load,remove);list.append(row)});
}
function loadDraft(d){
  for(const [id,value] of Object.entries({'youtube-title':d.title||'','youtube-description':d.description||'','sermon-topic':d.topic||'','sermon-speaker':d.speaker||'','sermon-passage':d.passage||'','service-date':d.date||'','youtube-privacy':d.privacy||'private'}))document.getElementById(id).value=value;
  document.querySelector('#title-count').textContent=`${(d.title||'').length} / 100`;transcriptCues=Array.isArray(d.cues)?d.cues:[];currentTranscriptName=d.transcriptName||'';renderTranscript();
  pendingDraftRange={fileName:d.fileName||'',start:d.start,end:d.end};
  if(duration&&d.end>d.start&&d.end<=duration&&(!d.fileName||!currentFile||d.fileName===currentFile.name)){startInput.value=fmt(d.start);endInput.value=fmt(d.end);pendingDraftRange=null;updateRange()}
  queueOrderDraft(d);
  document.querySelector('#archive-modal').classList.add('hidden');
  if(d.fileName&&!currentFile)showToast('작업 정보를 불러왔어요. 원본 영상 파일을 다시 선택해 주세요.');else if(d.fileName&&currentFile&&d.fileName!==currentFile.name)showToast('저장한 작업의 원본 영상 파일을 다시 선택해 주세요.');else showToast('저장한 작업을 불러왔어요.');
  editor.classList.remove('hidden');uploadCard.classList.add('hidden');
}
document.querySelector('#archive-nav').addEventListener('click',()=>{renderDrafts();document.querySelector('#archive-modal').classList.remove('hidden')});
document.querySelector('#archive-close').addEventListener('click',()=>document.querySelector('#archive-modal').classList.add('hidden'));
document.querySelector('#archive-done').addEventListener('click',()=>document.querySelector('#archive-modal').classList.add('hidden'));
document.querySelector('#archive-modal').addEventListener('click',e=>{if(e.target.id==='archive-modal')e.currentTarget.classList.add('hidden')});
const profileMenu=document.querySelector('#profile-menu');
const profileMenuTrigger=document.querySelector('#profile-menu-trigger');
function closeProfileMenu(){profileMenu.classList.add('hidden');profileMenuTrigger.setAttribute('aria-expanded','false')}
profileMenuTrigger.addEventListener('click',e=>{e.stopPropagation();const willOpen=profileMenu.classList.contains('hidden');profileMenu.classList.toggle('hidden');profileMenuTrigger.setAttribute('aria-expanded',String(willOpen))});
document.addEventListener('click',e=>{if(!profileMenu.contains(e.target)&&!profileMenuTrigger.contains(e.target))closeProfileMenu()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeProfileMenu()});
document.querySelector('#rename-workspace').addEventListener('click',()=>{
  closeProfileMenu();const nameInput=document.querySelector('#workspace-name-input');nameInput.value=document.querySelector('#workspace-name').textContent.trim();
  document.querySelector('#rename-modal').classList.remove('hidden');nameInput.focus();nameInput.select();
});
document.querySelector('#rename-close').addEventListener('click',()=>document.querySelector('#rename-modal').classList.add('hidden'));
document.querySelector('#rename-cancel').addEventListener('click',()=>document.querySelector('#rename-modal').classList.add('hidden'));
document.querySelector('#rename-modal').addEventListener('click',e=>{if(e.target.id==='rename-modal')e.currentTarget.classList.add('hidden')});
document.querySelector('#rename-form').addEventListener('submit',e=>{
  e.preventDefault();const name=document.querySelector('#workspace-name-input').value.trim();if(!name)return showToast('작업실 이름을 입력해 주세요.');
  document.querySelector('#workspace-name').textContent=name;
  try{localStorage.setItem('malssumcut-workspace-name',name)}catch{}
  document.querySelector('#rename-modal').classList.add('hidden');showToast('작업실 이름을 저장했어요.');
});
try{const savedWorkspaceName=localStorage.getItem('malssumcut-workspace-name');if(savedWorkspaceName)document.querySelector('#workspace-name').textContent=savedWorkspaceName}catch{}
document.querySelector('#youtube-settings').addEventListener('click',()=>{
  closeProfileMenu();const card=document.querySelector('#youtube-account-card');
  card.scrollIntoView({behavior:'smooth',block:'center'});document.querySelector('#connect-youtube').focus();
});
document.querySelector('#workspace-help').addEventListener('click',()=>{closeProfileMenu();document.querySelector('#modal').classList.remove('hidden')});
const mockupModal=document.querySelector('#mockup-modal');
function closeMockup(){mockupModal.classList.add('hidden')}
function showMockup(){mockupModal.classList.remove('hidden')}
document.querySelector('#show-mockup').addEventListener('click',showMockup);
document.querySelector('#mockup-close').addEventListener('click',closeMockup);
document.querySelector('#mockup-done').addEventListener('click',closeMockup);
mockupModal.addEventListener('click',e=>{if(e.target===mockupModal)closeMockup()});
document.querySelector('#mock-preview').addEventListener('click',()=>{const feedback=document.querySelector('#mock-feedback');feedback.textContent='실제 영상이 연결되면 18:42부터 47:16까지 영상과 소리를 미리 재생해요.';feedback.classList.remove('hidden')});
document.querySelector('#mock-adjust').addEventListener('click',()=>{const feedback=document.querySelector('#mock-feedback');feedback.textContent='이 시안은 예시 화면이에요. 실제 영상에서 구간을 확인한 뒤 이 버튼으로 적용하게 돼요.';feedback.classList.remove('hidden')});
if(new URLSearchParams(location.search).get('mockup')==='1')showMockup();
