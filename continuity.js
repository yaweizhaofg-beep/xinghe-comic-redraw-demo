'use strict';
async function readGeneratedVideo(url){
  let response;
  try{response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'});}catch{}
  if(response?.ok)return response.blob();
  if(new URL(url).hostname==='ark-acg-cn-beijing.tos-cn-beijing.volces.com'){
    try{
      response=await fetch('http://127.0.0.1:18769/video',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url}),credentials:'omit',referrerPolicy:'no-referrer'});
      if(response.ok)return response.blob();
    }catch{}
  }
  throw Error('无法读取供应商成片'+(response?'（HTTP '+response.status+'）':'，请检查成片链接有效期和媒体读取服务')+'。');
}
async function readTailFrame(videoUrl){
  const video=videoUrl instanceof Blob?videoUrl:await readGeneratedVideo(videoUrl);
  const source=await video.arrayBuffer();
  await loadSplitEngine();
  async function extract({data:{source,packed}}){
    try{
      const bytes=Uint8Array.from(atob(packed),c=>c.charCodeAt(0));
      const wasmBinary=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const core=await createFFmpegCore({wasmBinary});
      core.FS.writeFile('input',new Uint8Array(source));
      // Each decoded frame overwrites the same PNG, leaving the last displayed frame.
      if(core.exec('-i','input','-map','0:v:0','-an','-vsync','0','-update','1','tail.png')!==0)throw Error();
      const frame=core.FS.readFile('tail.png');
      postMessage({frame:frame.buffer},[frame.buffer]);
    }catch{postMessage({error:'无法提取上一段视频的尾帧，请检查该视频能否播放。'});}
  }
  const script='var _scriptDir="";const createFFmpegCore='+createFFmpegCore.toString()+';self.onmessage='+extract.toString();
  const url=URL.createObjectURL(new Blob([script],{type:'text/javascript'}));
  let worker;
  try{
    worker=new Worker(url);
    return await new Promise((resolve,reject)=>{
      worker.onerror=()=>reject(Error('尾帧提取组件运行失败。'));
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(new Blob([data.frame],{type:'image/png'}));
      worker.postMessage({source,packed:splitWasmGzip},[source]);
    });
  }finally{worker?.terminate();URL.revokeObjectURL(url);}
}

async function firstFrameFor(service,videoUrl,onProgress){
  const frame=await readTailFrame(videoUrl);
  if(!service.star){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(Error('无法读取首帧图片。'));
      reader.readAsDataURL(frame);
    });
  }
  onProgress?.('正在申请尾帧上传权限…');
  const auth=await fetch(new URL('/openapi/plugin/v1/assets/upload-sts',service.endpoint),{
    method:'POST',headers:{'X-API-KEY':service.key},credentials:'omit',redirect:'error'
  }).catch(()=>{throw Error('无法连接星核素材授权接口，请稍后重试。');});
  if(!auth.ok)throw Error('获取星核尾帧上传权限失败（HTTP '+auth.status+'）');
  const {data:d}=await auth.json();
  if(!d?.securityToken||!d.uploadPrefix)throw Error('星核未返回有效的素材上传凭证。');
  const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
  const digest=hex(await crypto.subtle.digest('SHA-256',await frame.arrayBuffer()));
  const key=d.uploadPrefix.replace(/\/$/,'')+'/'+digest.slice(0,2)+'/'+digest+'.png';
  const endpoint=new URL('https://'+d.endpoint.replace(/^https?:\/\//,'')).hostname;
  const host='https://'+d.bucket+'.'+endpoint;
  const timestamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const day=timestamp.slice(0,8),region=d.region.replace(/^oss-/,'');
  const fields={key,'x-oss-date':timestamp,'x-oss-security-token':d.securityToken,
    'x-oss-signature-version':'OSS4-HMAC-SHA256',
    'x-oss-credential':[d.accessKeyId,day,region,'oss','aliyun_v4_request'].join('/')};
  const conditions=[{bucket:d.bucket},...Object.entries(fields).map(([k,v])=>({[k]:v}))];
  const encode=value=>new TextEncoder().encode(value);
  const policy=btoa(Array.from(encode(JSON.stringify({expiration:new Date(Date.now()+300000).toISOString(),conditions})),n=>String.fromCharCode(n)).join(''));
  let secret=encode('aliyun_v4'+d.accessKeySecret);
  for(const part of [day,region,'oss','aliyun_v4_request',policy]){
    const signingKey=await crypto.subtle.importKey('raw',secret,{name:'HMAC',hash:'SHA-256'},false,['sign']);
    secret=await crypto.subtle.sign('HMAC',signingKey,encode(part));
  }
  const form=new FormData();
  for(const [name,value] of Object.entries({...fields,policy,'x-oss-signature':hex(secret)}))form.append(name,value);
  form.append('file',frame,'tail.png');
  onProgress?.('正在上传上一段尾帧…');
  const uploaded=await fetch(host,{method:'POST',body:form,credentials:'omit',redirect:'error'}).catch(()=>{throw Error('浏览器无法上传尾帧，请稍后重试。');});
  if(!uploaded.ok)throw Error('尾帧上传失败（HTTP '+uploaded.status+'）');
  return (d.publicUrlBase||host).replace(/\/$/,'')+'/'+key.split('/').map(encodeURIComponent).join('/');
}
