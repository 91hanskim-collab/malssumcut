let recognizer;
self.onmessage=async({data:{id,samples}})=>{
  try{
    if(!recognizer){
      self.postMessage({progress:'Whisper 모델을 내려받고 있어요. 인터넷 연결이 필요해요.'});
      const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
      env.allowLocalModels=false;
      env.backends.onnx.wasm.numThreads=1;
      recognizer=await pipeline('automatic-speech-recognition','onnx-community/whisper-tiny',{dtype:'q8',device:'wasm'});
    }
    const result=await recognizer(samples,{language:'korean',task:'transcribe',return_timestamps:true,chunk_length_s:30,stride_length_s:5});
    const cues=(result.chunks||[]).filter(c=>Array.isArray(c.timestamp)&&Number.isFinite(c.timestamp[0])).map(c=>({start:c.timestamp[0],end:c.timestamp[1]??samples.length/16000,text:c.text.trim()}));
    self.postMessage({id,cues});
  }catch(e){self.postMessage({id,error:e.message||'Whisper 분석에 실패했어요.'})}
};
