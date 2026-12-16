const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseEditRequest}=require('../edit-request.js');
test('한국어 요청에서 순서와 시간을 읽는다',()=>{
  assert.deepEqual(parseEditRequest('설교랑 기도회 부분만 편집해서 합쳐줘'),{orders:['sermon','group_prayer'],startBefore:0,endAfter:0});
  assert.deepEqual(parseEditRequest('찬양이랑 성경봉독만 연결해줘'),{orders:['praise','reading'],startBefore:0,endAfter:0});
  assert.deepEqual(parseEditRequest('설교 시작 10초 전부터 끝 5초 후까지'),{orders:['sermon'],startBefore:10,endAfter:5});
});
test('지원하지 않는 요청을 적용하지 않는다',()=>{
  for(const input of ['', '설교 말고 찬양', '설교 찬양 기도회', '설교 시작 2분 전', '마지막 기도까지', '설교 역순으로'])
    assert.ok(parseEditRequest(input).error,input);
});
test('중복 순서는 한 번만 사용한다',()=>{
  assert.deepEqual(parseEditRequest('설교 설교만 편집').orders,['sermon']);
});
