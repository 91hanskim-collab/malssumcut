// Optional private cloud drafts. Original video files stay on the device.
if(window.APP_CONFIG?.browserProcessing&&window.APP_CONFIG?.supabaseUrl){
  const cfg=window.APP_CONFIG, sessionKey='malssumcut-cloud-session';
  const button=document.createElement('button');
  button.className='nav-item';button.type='button';button.textContent='☁  클라우드 작업';
  document.querySelector('#archive-nav').after(button);
  const dialog=document.createElement('dialog');
  dialog.style.cssText='width:min(92vw,480px);max-height:85vh;overflow:auto;border:1px solid #ccd8d6;border-radius:16px;padding:24px;color:#18332e;background:white';
  dialog.innerHTML='<h2>클라우드 작업</h2><p>계정별 작업 정보와 자막을 저장해요. 원본 영상은 저장하지 않아요.</p><form><label>이메일<input name="email" type="email" required autocomplete="email"></label><label>비밀번호<input name="password" type="password" minlength="6" required autocomplete="current-password"></label><div style="display:flex;gap:8px;margin:12px 0"><button class="primary-button" type="submit">로그인</button><button class="secondary-button" type="button" data-signup>회원가입</button></div></form><div data-account hidden><p data-user></p><button class="primary-button" data-save>현재 작업 저장</button> <button class="secondary-button" data-logout>로그아웃</button><div data-list></div></div><p data-status role="status"></p><button class="secondary-button" data-close>닫기</button>';
  document.body.append(dialog);
  const $=s=>dialog.querySelector(s),form=$('form'),status=m=>{$('[data-status]').textContent=m};
  let session;try{session=JSON.parse(localStorage.getItem(sessionKey)||'null')}catch{}
  function remember(s){session=s;if(s)localStorage.setItem(sessionKey,JSON.stringify(s));else localStorage.removeItem(sessionKey)}
  function view(){form.hidden=!!session;$('[data-account]').hidden=!session;$('[data-user]').textContent=session?.user?.email||''}
  async function request(path,{method='GET',body,token,prefer}={}){
    const headers={apikey:cfg.supabasePublishableKey,'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    if(prefer)headers.Prefer=prefer;
    const r=await fetch(cfg.supabaseUrl+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    const data=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(data.msg||data.message||data.error_description||data.error||'클라우드 요청에 실패했어요.');
    return data;
  }
  async function token(){
    if(!session)throw new Error('로그인해 주세요.');
    if(session.expires_at&&session.expires_at*1000<Date.now()+60000){
      try{remember(await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token}}))}
      catch(e){remember(null);view();throw new Error('다시 로그인해 주세요.')}
    }
    return session.access_token;
  }
  async function list(){
    const rows=await request('/rest/v1/malssumcut_drafts?select=id,title,payload,updated_at&order=updated_at.desc&limit=50',{token:await token()});
    const root=$('[data-list]');root.replaceChildren();
    if(!rows.length){root.textContent='저장한 작업이 없어요.';return}
    for(const row of rows){
      const b=document.createElement('button');b.className='secondary-button';b.style.cssText='display:block;margin:8px 0;text-align:left';
      b.textContent=row.title+' · '+new Date(row.updated_at).toLocaleDateString('ko-KR');
      b.onclick=()=>{loadDraft(row.payload);dialog.close()};root.append(b);
    }
  }
  async function auth(signup){
    if(!form.reportValidity())return;
    status('연결 중이에요.');
    try{
      const data=await request(signup?'/auth/v1/signup':'/auth/v1/token?grant_type=password',{method:'POST',body:{email:form.email.value,password:form.password.value}});
      form.password.value='';
      if(!data.access_token){status('이메일 확인 링크를 확인한 뒤 로그인해 주세요.');return}
      remember(data);view();status('로그인했어요.');await list();
    }catch(e){status(e.message)}
  }
  form.onsubmit=e=>{e.preventDefault();auth(false)};
  $('[data-signup]').onclick=()=>auth(true);
  button.onclick=async()=>{view();status('');dialog.showModal();if(session)try{await list()}catch(e){status(e.message)}};
  $('[data-close]').onclick=()=>dialog.close();
  $('[data-logout]').onclick=()=>{remember(null);view();status('이 기기에서 로그아웃했어요.')};
  $('[data-save]').onclick=async()=>{
    try{
      const id=saveDraft();if(!id)throw new Error('작업을 먼저 저장해 주세요.');
      const draft=getSavedDrafts().find(d=>d.id===id);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('안전한 HTTPS 주소에서 다시 열어 주세요.');
      if(new TextEncoder().encode(JSON.stringify(draft)).length>60000)throw new Error('자막이 커서 클라우드 저장 한도를 넘어요. 브라우저 저장을 이용해 주세요.');
      const access=await token();
      await request('/rest/v1/malssumcut_drafts?on_conflict=id',{method:'POST',token:access,prefer:'resolution=merge-duplicates,return=representation',body:{id,user_id:session.user.id,title:(draft.title||draft.topic||draft.fileName||'작업').slice(0,100),payload:draft,updated_at:new Date().toISOString()}});
      status('클라우드에 저장했어요.');await list();
    }catch(e){status(e.message)}
  };
}
