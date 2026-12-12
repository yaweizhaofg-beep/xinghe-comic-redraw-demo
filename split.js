'use strict';
// Runs in a dedicated worker. Both the original video and exported clips stay local.
async function splitWorker({data:{file,duration,packed}}){
  try{
    const bytes=Uint8Array.from(atob(packed),c=>c.charCodeAt(0));
    const wasmBinary=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const core=await createFFmpegCore({wasmBinary});
    core.FS.writeFile('source',new Uint8Array(await file.arrayBuffer()));
    const scenes=[],pauses=[];
    const run=(args)=>{
      core.reset();
      if(core.exec(...args)!==0)throw Error('视频解码或分集导出失败，请检查原片是否可以播放。');
    };
    postMessage({status:'正在查找镜头切换和声音停顿'});
    core.setLogger(({message})=>{
      const cut=message.match(/pts_time:\s*([\d.]+)/);
      if(cut)scenes.push(Number(cut[1]));
      const pause=message.match(/silence_end:\s*([\d.]+).*silence_duration:\s*([\d.]+)/);
      if(pause)pauses.push(Number(pause[1])-Number(pause[2])/2);
    });
    run(['-hide_banner','-i','source','-vf',"scale=160:-2,select='gt(scene,0.23)',showinfo",'-af','silencedetect=n=-32dB:d=0.18','-f','null','-']);
    const count=Math.ceil(duration/15),bounds=[0];
    for(let i=1;i<count;i++){
      const start=bounds[i-1],left=count-i,ideal=start+(duration-start)/(left+1);
      const min=Math.max(start+Math.min(8,duration/count*.75),duration-left*15),max=Math.min(start+15,duration-left*Math.min(8,duration/count*.75));
      const choices=[{t:ideal,bonus:0},...pauses.map(t=>({t,bonus:2.6})),...scenes.map(t=>({t,bonus:1.8}))];
      const score=c=>Math.abs(c.t-ideal)-c.bonus-(c.bonus&&pauses.some(t=>Math.abs(t-c.t)<.25)&&scenes.some(t=>Math.abs(t-c.t)<.25)?1:0);
      const best=choices.filter(c=>c.t>=min&&c.t<=max).sort((a,b)=>score(a)-score(b))[0];
      bounds.push(best?.t??ideal);
    }
    bounds.push(duration);
    core.setLogger(()=>{});
    for(let i=0;i<count;i++){
      postMessage({status:'正在切分原片 · '+Math.round(i/count*100)+'%'});
      const start=bounds[i],end=bounds[i+1];
      run(['-ss',String(start),'-i','source','-t',String(end-start),'-map','0:v:0','-map','0:a:0?','-vf',"scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",'-c:v','libx264','-preset','ultrafast','-crf','20','-maxrate','5M','-bufsize','5M','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart','episode.mp4']);
      const output=core.FS.readFile('episode.mp4');
      core.FS.unlink('episode.mp4');
      postMessage({start,end,buffer:output.buffer},[output.buffer]);
    }
    postMessage({done:true});
  }catch(error){postMessage({error:error.message||'切分失败'});}
}
let engineLoad;
function loadSplitEngine(){
  if(!engineLoad)engineLoad=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='vendor/split-engine.js';
    script.onload=resolve;
    script.onerror=()=>{engineLoad=null;reject(Error('切分组件加载失败，请重试。'));};
    document.head.append(script);
  });
  return engineLoad;
}
async function splitVideoFile(file,duration,progress){
  await loadSplitEngine();
  const code='var _scriptDir="";const createFFmpegCore='+createFFmpegCore.toString()+';self.onmessage='+splitWorker.toString();
  const uri=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  let worker;
  try{
    worker=new Worker(uri);
    return await new Promise((resolve,reject)=>{
      const clips=[];
      worker.onerror=()=>reject(Error('本机切分组件运行失败，请检查浏览器可用内存并重试。'));
      worker.onmessage=({data})=>{
        if(data.error)reject(Error(data.error));
        else if(data.done)resolve(clips);
        else if(data.status)progress(data.status);
        else if(data.buffer){
          const name=file.name.replace(/\.[^.]+$/,'')+' · 第'+String(clips.length+1).padStart(2,'0')+'集.mp4';
          clips.push({file:new File([data.buffer],name,{type:'video/mp4'}),start:data.start,end:data.end});
        }
      };
      worker.postMessage({file,duration,packed:splitWasmGzip});
    });
  }finally{worker?.terminate();URL.revokeObjectURL(uri);}
}
