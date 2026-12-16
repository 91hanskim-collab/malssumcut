// Select up to two service orders and retain each order's editable range.
const orderNames={sermon:'설교',reading:'성경봉독',praise:'찬양',group_prayer:'기도회'};
const orderChecks=[...document.querySelectorAll('[data-order]')];
const analysisStatus=document.querySelector('#local-analysis-status');
const candidateLabel=document.querySelector('#candidate-label');
const candidateSelect=document.querySelector('#candidate-select');
const selectedList=document.querySelector('#selected-orders');
let selectedOrders=['sermon'], activeOrder='sermon', localResult=null, analysisRunning=false, analyzedFile=null;
let orderRanges={}, candidateIndexes={}, pendingOrderDraft=null;
function restoreOrderDraft(d){
  const keys=(d.orders||['sermon']).filter(k=>Object.hasOwn(orderNames,k)).slice(0,2);
  if(!keys.length)return;
  selectedOrders=keys;activeOrder=keys.includes(d.activeOrder)?d.activeOrder:keys[0];
  orderRanges={...d.orderRanges};
  if(!d.orders&&Number.isFinite(d.start)&&Number.isFinite(d.end))orderRanges.sermon={start:d.start,end:d.end};
  candidateIndexes={};loadActiveOrder();
}
function queueOrderDraft(d){
  pendingOrderDraft=d;
  if(currentFile&&localResult&&(!d.fileName||d.fileName===currentFile.name)){
    restoreOrderDraft(d);pendingOrderDraft=null;
  }
}

function currentOrderName(){return selectedOrders.map(k=>orderNames[k]).join('·')||'선택';}
function getCombinedRanges(){
  return selectedOrders.map(key=>({key,...(key===activeOrder?getRange():(orderRanges[key]||{start:0,end:0}))}))
    .sort((a,b)=>a.start-b.start);
}
function combinedRangeError(ranges=getCombinedRanges()){
  if(!ranges.length)return '예배 순서를 한 개 또는 두 개 선택해 주세요.';
  if(ranges.some(r=>!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.start<0||r.end<=r.start||r.end>duration))
    return '선택한 모든 구간의 시작과 끝을 확인해 주세요.';
  if(ranges.some((r,i)=>i>0&&ranges[i-1].end>r.start))return '두 구간이 겹쳐요. 시작과 끝을 조정해 주세요.';
  return '';
}
function saveActiveRange(){
  if(activeOrder)orderRanges[activeOrder]=getRange();
}
function updateSelectionSummary(){
  selectedOrders.forEach(key=>{
    const el=selectedList.querySelector('[data-time-for="'+key+'"]');
    const r=key===activeOrder?getRange():orderRanges[key];
    if(el)el.textContent=r&&r.end>r.start?fmt(r.start)+' ~ '+fmt(r.end):'시간 지정 필요';
  });
  document.querySelector('#upload-order-label').textContent='선택';
}
function renderOrderControls(){
  document.querySelector('#suggest-from-transcript').disabled=activeOrder!=='sermon';
  orderChecks.forEach(input=>{
    input.checked=selectedOrders.includes(input.dataset.order);
    input.disabled=!input.checked&&selectedOrders.length>=2;
  });
  selectedList.replaceChildren();
  selectedOrders.forEach(key=>{
    const button=document.createElement('button');button.type='button';
    button.className='edit-order'+(key===activeOrder?' active':'');
    button.setAttribute('aria-pressed',String(key===activeOrder));
    const label=document.createElement('strong');label.textContent=orderNames[key]+' 편집';
    const time=document.createElement('small');time.dataset.timeFor=key;
    button.append(label,time);
    button.addEventListener('click',()=>{if(key!==activeOrder){saveActiveRange();activeOrder=key;loadActiveOrder()}});
    selectedList.append(button);
  });
  updateSelectionSummary();
}
function useCandidate(index){
  const c=localResult?.candidates?.[activeOrder]?.[index];
  if(!c)return;
  candidateIndexes[activeOrder]=index;
  const start=clamp(c.start,0,duration),end=clamp(c.end,0,duration);
  orderRanges[activeOrder]={start,end};
  startInput.value=fmt(start);endInput.value=fmt(end);
  document.querySelector('.selection-label').textContent=orderNames[activeOrder]+' 구간';
  updateRange();seek(start);
  analysisStatus.textContent=orderNames[activeOrder]+' 후보 '+(index+1)+' / '+localResult.candidates[activeOrder].length+
    ' · 단서 “'+c.evidence+'” · 시간을 확인해 주세요.';
}
function loadActiveOrder(){
  candidateSelect.replaceChildren();
  const candidates=localResult?.candidates?.[activeOrder]||[];
  candidateLabel.classList.toggle('hidden',!candidates.length);
  if(!activeOrder){
    startInput.value='00:00';endInput.value='00:00';
    analysisStatus.textContent='예배 순서를 한 개 또는 두 개 체크해 주세요.';
    renderOrderControls();updateRange();return;
  }
  candidates.forEach((c,i)=>{
    const option=document.createElement('option');option.value=String(i);
    option.textContent=fmt(c.start)+' ~ '+fmt(c.end);candidateSelect.append(option);
  });
  candidateSelect.value=String(candidateIndexes[activeOrder]||0);
  const saved=orderRanges[activeOrder];
  if(saved){
    startInput.value=fmt(saved.start);endInput.value=fmt(saved.end);
    analysisStatus.textContent=orderNames[activeOrder]+' 시간을 확인해 주세요.';
  }else if(candidates.length){useCandidate(Number(candidateSelect.value))}
  else{
    startInput.value='00:00';endInput.value='00:00';
    analysisStatus.textContent=localResult?orderNames[activeOrder]+' 전환 단서를 찾지 못했어요. 시간을 직접 지정해 주세요.':'로컬 음성 분석 결과를 기다리고 있어요.';
  }
  document.querySelector('.selection-label').textContent=orderNames[activeOrder]+' 구간';
  renderOrderControls();updateRange();
}
orderChecks.forEach(input=>input.addEventListener('change',()=>{
  saveActiveRange();
  const key=input.dataset.order;
  if(input.checked){
    if(selectedOrders.length>=2){input.checked=false;return}
    selectedOrders.push(key);activeOrder=key;
  }else{
    selectedOrders=selectedOrders.filter(k=>k!==key);
    if(activeOrder===key)activeOrder=selectedOrders[0]||null;
  }
  loadActiveOrder();
}));
candidateSelect.addEventListener('change',()=>useCandidate(Number(candidateSelect.value)));

async function analyzeLocally(){
  if(!currentFile||!duration||analysisRunning)return;
  const file=currentFile;
  analysisRunning=true;localResult=null;analyzedFile=file;orderRanges={};candidateIndexes={};
  if(!window.APP_CONFIG?.browserProcessing){selectedOrders=['sermon'];activeOrder='sermon'}
  loadActiveOrder();
  const change=document.querySelector('#change-video');change.disabled=true;
  const retry=document.querySelector('#find-sermon');retry.disabled=true;
  try{
    if(window.APP_CONFIG?.browserProcessing){
      const {analyze}=await import('./browser-engine.js');
      const result=await analyze(file,duration,message=>{analysisStatus.textContent=message});
      if(currentFile!==file)return;
      localResult=result;orderRanges={};candidateIndexes={};
      for(const key of selectedOrders){
        const c=result.candidates?.[key]?.[0];
        if(c)orderRanges[key]={start:clamp(c.start,0,duration),end:clamp(c.end,0,duration)};
      }
      transcriptCues=result.cues;currentTranscriptName='Whisper 자막';
      document.querySelector('#transcript-search').value='';renderTranscript();
      document.querySelector('#transcript-hint').textContent='Whisper가 만든 자막이에요. 인식 오류가 있을 수 있어요.';
      loadActiveOrder();
      if(pendingOrderDraft&&(!pendingOrderDraft.fileName||pendingOrderDraft.fileName===file.name)){restoreOrderDraft(pendingOrderDraft);pendingOrderDraft=null}
      return;
    }
    analysisStatus.textContent='로컬 분석기 연결을 확인하고 있어요.';
    const status=await fetch('/api/status',{cache:'no-store'});
    if(!status.ok||!(await status.json()).ready)throw new Error('로컬 Whisper 서버가 필요해요. README의 실행 방법을 확인해 주세요.');
    analysisStatus.textContent='영상을 내 컴퓨터의 분석기로 전달하고 있어요.';
    const response=await fetch('/api/analyze',{method:'POST',headers:{'X-Malssumcut-Local':'1','Content-Type':'application/octet-stream'},body:file});
    const start=await response.json();
    if(!response.ok)throw new Error(start.error||'분석을 시작하지 못했어요.');
    analysisStatus.textContent='Whisper가 음성을 분석하고 있어요. 긴 영상은 오래 걸릴 수 있어요.';
    while(true){
      await new Promise(resolve=>setTimeout(resolve,2500));
      const reply=await fetch('/api/jobs/'+start.job,{cache:'no-store'});const job=await reply.json();
      if(!reply.ok||job.state==='error')throw new Error(job.error||'분석 작업을 확인할 수 없어요.');
      if(job.state==='done'){
        if(currentFile!==file)return;
        localResult=job.result;orderRanges={};candidateIndexes={};
        for(const key of selectedOrders){
          const c=localResult.candidates?.[key]?.[0];
          if(c)orderRanges[key]={start:clamp(c.start,0,duration),end:clamp(c.end,0,duration)};
        }
        transcriptCues=localResult.cues;currentTranscriptName='Whisper 로컬 자막';
        document.querySelector('#transcript-search').value='';renderTranscript();
        document.querySelector('#transcript-hint').textContent='Whisper가 만든 자막이에요. 인식 오류가 있을 수 있어요.';
        loadActiveOrder();
        if(pendingOrderDraft&&(!pendingOrderDraft.fileName||pendingOrderDraft.fileName===file.name)){restoreOrderDraft(pendingOrderDraft);pendingOrderDraft=null}
        return;
      }
    }
  }catch(err){analysisStatus.textContent=err.message||'로컬 분석에 실패했어요.';analyzedFile=null}
  finally{analysisRunning=false;change.disabled=false;retry.disabled=false}
}
video.addEventListener('loadedmetadata',()=>{
  if(window.APP_CONFIG?.browserProcessing){
    if(currentFile!==analyzedFile){
      localResult=null;analyzedFile=null;orderRanges={};candidateIndexes={};loadActiveOrder();
      analysisStatus.textContent='브라우저 AI 분석 시작을 눌러 주세요. 첫 실행에 모델과 영상 도구를 내려받아요. 영상은 기기에서 처리돼요.';
    }
  }else if(currentFile!==analyzedFile)analyzeLocally();
});
document.querySelector('#find-sermon').addEventListener('click',()=>{
  if(localResult){delete orderRanges[activeOrder];loadActiveOrder()}else analyzeLocally();
});
renderOrderControls();
