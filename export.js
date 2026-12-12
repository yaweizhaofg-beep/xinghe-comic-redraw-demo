'use strict';
async function exportWorker({data:{parts,packed}}){
  let current='';
  try{
    const bytes=Uint8Array.from(atob(packed),c=>c.charCodeAt(0));
    const wasmBinary=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const core=await createFFmpegCore({wasmBinary});
    const files=[];
    let width,height;
    function run(args){
      core.reset();
      if(core.exec(...args)!==0)throw Error('视频合成失败，请检查片段能否正常播放。');
    }
    for(const [index,part] of parts.entries()){
      current=part.label;
      postMessage({status:'正在处理'+current+'（'+(index+1)+'/'+parts.length+'）'});
      const input=await new Promise(resolve=>{
        self.onmessage=event=>resolve(event.data);
        postMessage({request:index});
      });
      core.FS.writeFile('input',new Uint8Array(input));
      let audio=false,size,duration;
      core.setLogger(({message})=>{
        const clock=message.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
        if(clock)duration=Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]);
        if(/Stream #.*Audio:/.test(message))audio=true;
        if(/Stream #.*Video:/.test(message))size=message.match(/,\s*(\d{2,5})x(\d{2,5})\b/);
      });
      core.reset();
      core.exec('-hide_banner','-i','input');
      core.setLogger(()=>{});
      if(!size)throw Error('无法读取视频画面。');
      if(!width){
        width=Math.max(2,Math.round(Number(size[1])/2)*2);
        height=Math.max(2,Math.round(Number(size[2])/2)*2);
      }
      const file='part'+index+'.mp4';
      run(['-i','input',...(audio?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']),
        '-map','0:v:0','-map',audio?'0:a:0':'1:a:0','-vf',
        'scale='+width+':'+height+':force_original_aspect_ratio=decrease,pad='+width+':'+height+':(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30',
        '-af','apad','-shortest',...(duration>0?['-t',String(duration)]:[]),'-c:v','libx264','-preset','ultrafast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2',file]);
      files.push(file);
      core.FS.unlink('input');
    }
    current='合并成片';
    postMessage({status:'正在封装 MP4'});
    core.FS.writeFile('list',files.map(name=>'file '+name).join('\n')+'\n');
    run(['-f','concat','-safe','0','-i','list','-c','copy','-movflags','+faststart','final.mp4']);
    const result=core.FS.readFile('final.mp4');
    postMessage({buffer:result.buffer},[result.buffer]);
  }catch(error){postMessage({error:current+'：'+(error.message||'导出失败')});}
}

async function assembleFilm(parts,onProgress){
  await loadSplitEngine();
  const code='var _scriptDir="";const createFFmpegCore='+createFFmpegCore.toString()+';self.onmessage='+exportWorker.toString();
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  let worker;
  try{
    worker=new Worker(url);
    return await new Promise((resolve,reject)=>{
      worker.onerror=()=>reject(Error('导出组件运行失败，请检查可用内存。'));
      worker.onmessage=async({data})=>{
        if(Number.isInteger(data.request)){
          const part=parts[data.request];
          try{
            const response=await fetch(part.url);
            if(!response.ok)throw Error('HTTP '+response.status);
            const input=await response.arrayBuffer();
            worker.postMessage(input,[input]);
          }catch(error){reject(Error(part.label+'：无法读取转绘视频（'+error.message+'）'));}
          return;
        }
        if(data.error)reject(Error(data.error));
        else if(data.status)onProgress(data.status);
        else resolve(new Blob([data.buffer],{type:'video/mp4'}));
      };
      worker.postMessage({parts,packed:splitWasmGzip});
    });
  }finally{worker?.terminate();URL.revokeObjectURL(url);}
}
