// Korean editing requests are interpreted locally without a paid API.
(function(root){
  function parseEditRequest(input){
    const text=String(input||'').trim();
    if(!text)return {error:'편집 요청을 입력해 주세요.'};
    if(/제외|빼(?:고|줘|주세요|기)|말고|없이|않|삭제|안\s*넣|안\s*되|취소/.test(text))
      return {error:'제외하거나 취소하는 요청은 아직 지원하지 않아요. 포함할 순서만 적어 주세요.'};
    const patterns=[['sermon',/설교|말씀\s*선포/g],['reading',/성경\s*봉독|본문\s*봉독/g],['praise',/찬양|찬송/g],['group_prayer',/기도회|합심\s*기도|통성\s*기도/g]];
    const hits=[];
    for(const [key,pattern] of patterns)for(const m of text.matchAll(pattern))hits.push({key,index:m.index});
    const orders=[...new Set(hits.sort((a,b)=>a.index-b.index).map(h=>h.key))];
    if(!orders.length)return {error:'설교, 성경봉독, 찬양, 기도회 중 포함할 순서를 적어 주세요.'};
    if(orders.length>2)return {error:'한 번에 최대 두 순서까지 요청할 수 있어요.'};
    let startBefore=0,endAfter=0;
    const before=text.match(/시작\s*(?:보다|에서|은|을|시간)?\s*(\d+)\s*초\s*전/);
    const after=text.match(/(?:끝|마무리)\s*(?:보다|에서|은|을|시간)?\s*(\d+)\s*초\s*(?:후|뒤)/);
    if(before)startBefore=Number(before[1]);
    if(after)endAfter=Number(after[1]);
    if(startBefore>300||endAfter>300)return {error:'앞뒤 추가 시간은 각각 300초까지 지원해요.'};
    if(/\d+\s*(초|분)/.test(text.replace(before?.[0]||'__none__','').replace(after?.[0]||'__none__','')))
      return {error:'시간 조정은 “시작 10초 전”, “끝 5초 후” 형식으로 적어 주세요.'};
    if(/마지막\s*기도|첫\s*번째|두\s*번째|순서\s*바꿔|역순/.test(text))
      return {error:'세부 순서 지정은 아직 지원하지 않아요. 후보 구간에서 시간을 조정해 주세요.'};
    return {orders,startBefore,endAfter};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={parseEditRequest};
  else root.parseEditRequest=parseEditRequest;
})(typeof globalThis!=='undefined'?globalThis:this);
