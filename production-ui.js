(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const key = 'malssumcut.churchTemplate';
  const church = el('template-church'), style = el('template-style');
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    church.value = typeof saved.church === 'string' ? saved.church.slice(0,60) : '';
    if (saved.style === 'navy') style.value = 'navy';
  } catch (_) {}
  function remember() {
    try { localStorage.setItem(key, JSON.stringify({church:church.value, style:style.value})); } catch (_) {}
  }
  church.addEventListener('input', remember);
  style.addEventListener('change', remember);
  el('church-template').addEventListener('change', () => {
    el('template-fields').hidden = !el('church-template').checked;
  });
  window.updateProductionCaptions = () => {
    const count = typeof transcriptCues !== 'undefined' ? transcriptCues.length : 0;
    el('caption-option-hint').textContent = count
      ? '분석한 자막을 선택 구간에 맞춰 영상에 넣어요. 자막 목록에서 수정할 수 있어요.'
      : 'Whisper 분석 또는 자막 파일을 불러오면 사용할 수 있어요.';
    el('selected-srt').disabled = !count;
  };
  window.getProductionOptions = () => {
    const title = el('template-title').value.trim() || el('sermon-topic').value.trim() || '예배 말씀';
    return {
      enhanceAudio: el('enhance-audio').checked,
      captions: el('burn-captions').checked ? transcriptCues.map(c=>({start:c.start,end:c.end,text:c.text})) : [],
      template: el('church-template').checked ? {
        church:church.value.trim(), title, style:style.value, speaker:el('sermon-speaker').value.trim()
      } : null
    };
  };
  let previewUrl=null, previewRun=0;
  const dialog=el('production-preview'), preview=el('production-preview-video'), status=el('production-preview-status');
  function clearPreview(){
    previewRun++;preview.pause();preview.removeAttribute('src');preview.load();preview.hidden=true;
    if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}
  }
  el('close-production-preview').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',clearPreview);
  window.previewProductionClip=async()=>{
    clearPreview();const run=previewRun;
    status.textContent='설정을 적용한 영상을 만들고 있어요. 영상 길이에 따라 오래 걸릴 수 있어요.';
    dialog.showModal();
    try{
      const blob=await createSelectedClip(progress=>{
        if(run===previewRun)status.textContent='미리보기 영상 만드는 중 · '+Math.round(progress*100)+'%';
      });
      if(run!==previewRun)return;
      previewUrl=URL.createObjectURL(blob);preview.src=previewUrl;preview.hidden=false;
      status.textContent='재생해서 음성과 자막, 교회 화면을 확인해 주세요.';
    }catch(err){if(run===previewRun)status.textContent=err.message||'미리보기를 만들지 못했어요.';}
  };
  el('selected-srt').addEventListener('click', async () => {
    const ranges = getCombinedRanges(), error = combinedRangeError(ranges);
    if (error) return showToast(error);
    const {mapCaptions, toSrt} = await import('./production-render.js');
    const cues = mapCaptions(transcriptCues, ranges);
    if (!cues.length) return showToast('선택 구간에 자막이 없어요.');
    const url = URL.createObjectURL(new Blob([toSrt(cues)], {type:'application/x-subrip;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url; a.download = '말씀컷_선택구간.srt'; a.click();
    setTimeout(()=>URL.revokeObjectURL(url), 60000);
  });
})();
