'use strict';
const mediaProviders = (() => {
  const origin = 'https://ai-tools.xingyao-mcn.cn';
  const starPaths = {image:'/openapi/v1', video:'/openapi/v1/seedance'};
  const sizes = {'16:9':'1536x1024', '9:16':'1024x1536', '1:1':'1024x1024'};

  function connection(kind, {base, key}) {
    const url = new URL(base);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !key) {
      throw Error('请填写 HTTPS 基础地址和密钥。');
    }
    const endpoint = url.href.replace(/\/+$/, '');
    const star = endpoint === origin + starPaths[kind];
    return {endpoint, key, star};
  }

  function configure(kind, draft) {
    const service = connection(kind,draft);
    const {model,route} = draft;
    if (!model) throw Error('请选择模型或填写模型编码。');
    if (kind === 'image' && service.star && !route) throw Error('请选择可用图片线路，或填写线路 ID。');
    if (kind === 'text') {
      const endpoint = new URL(service.endpoint);
      if (!endpoint.pathname.endsWith('/chat/completions')) endpoint.pathname += '/chat/completions';
      return {...service,endpoint,model};
    }
    return {...service,model,route,supportedRatios:draft.supportedRatios};
  }

  async function catalog(kind,draft) {
    const service=connection(kind,draft);
    service.endpoint=service.endpoint.replace(/\/chat\/completions$/, '');
    const response=await request(service,kind==='image'&&service.star?'images/models':'models');
    const rows=Array.isArray(response)?response:response.data;
    if (!Array.isArray(rows)) throw Error('供应商未返回有效的模型目录。');
    return rows.map(row=>({
      model:row.model_key||row.id,
      name:row.name,
      route:row.route_id,
      line:row.route_name,
      supportedRatios:Array.isArray(row.supported_aspect_ratios)?row.supported_aspect_ratios:[]
    })).filter(row=>typeof row.model==='string'&&row.model);
  }

  async function request(service, path, payload, orderKey) {
    const headers = service.star ? {'X-API-KEY':service.key} : {Authorization:'Bearer '+service.key};
    if (payload && !(payload instanceof FormData)) headers['Content-Type'] = 'application/json';
    if (orderKey) headers['Idempotency-Key'] = orderKey;
    let response;
    try {
      response = await fetch(service.endpoint + '/' + path, {
        method:payload ? 'POST' : 'GET', headers, body:payload instanceof FormData ? payload : payload ? JSON.stringify(payload) : undefined,
        credentials:'omit', redirect:'error', signal:AbortSignal.timeout(60000)
      });
    } catch (error) {
      throw Error(error.name === 'TimeoutError' ? '接口响应超时，请先核对供应商任务记录。' :
        '浏览器连接失败，请检查 HTTPS 地址及供应商的跨域访问设置（CORS）。');
    }
    const result = await response.json().catch(() => null);
    const detail = result?.error?.message ?? result?.message ?? result?.msg ?? result?.error;
    const explanation = typeof detail==='string' ? detail.replaceAll(service.key,'[密钥已隐藏]').slice(0,240) : '';
    const task=(result?.data??result);
    if (!response.ok || (result?.code != null && Number(result.code) !== 0) || (result?.error&&!task?.status)) {
      const error=new Error('供应商接口失败'+(!response.ok?'（HTTP '+response.status+'）':'')+(explanation?'：'+explanation:'，请查看供应商控制台。'));
      error.status=response.status;
      throw error;
    }
    if(!result)throw Error('供应商未返回有效 JSON。');
    return result;
  }

  const httpsMedia = value => typeof value === 'string' && /^https:\/\//i.test(value) ? value : '';
  async function image(service, prompt, ratio, pending, onTask, onStatus) {
    const path = 'images/generations';
    if (!service.star) {
      const params={model:service.model,prompt,...(sizes[ratio]?{size:sizes[ratio]}:{})};
      let body=params;
      const refs=pending.refs||[];
      if(refs.length){
        body=new FormData();
        for(const [name,value] of Object.entries(params))body.append(name,value);
        for(const [i,url] of refs.entries()){
          const response=await fetch(url,{credentials:'omit'});
          if(!response.ok)throw Error('无法读取第 '+(i+1)+' 张历史参考图。');
          const blob=await response.blob();
          const ext={'image/jpeg':'jpg','image/webp':'webp'}[blob.type]||'png';
          body.append(refs.length===1?'image':'image[]',blob,'reference-'+(i+1)+'.'+ext);
        }
      }
      const result=await request(service,refs.length?'images/edits':path,body);
      const first = result.data?.[0];
      const url = httpsMedia(first?.url) || (first?.b64_json ? 'data:image/png;base64,'+first.b64_json : '');
      if (!url) throw Error('接口没有返回可用的图片。');
      return url;
    }
    if (!pending.id) {
      if(ratio!=='auto'&&service.supportedRatios?.length&&!service.supportedRatios.includes(ratio)){
        const error=new Error('所选图片线路不支持 '+ratio+'。请在作品设置中选择自动比例或该线路支持的比例：'+service.supportedRatios.join('、')+'。');
        error.code='IMAGE_RATIO';
        throw error;
      }
      const result = await request(service,path,{model_key:service.model, route_id:service.route, prompt,
        ...(pending.refs?.length?{ref_urls:pending.refs}:{}),
        ...(ratio==='auto'?{}:{aspect_ratio:ratio})},pending.order);
      pending.id = (result.data ?? result).task_id;
      if (!pending.id) throw Error('星核未返回图片任务编号。');
      await onTask?.();
    }
    for (let attempt=0; attempt<45; attempt++) {
      const response = await request(service, 'images/tasks/'+encodeURIComponent(pending.id));
      const result = response.data ?? response;
      if (result.status === 'succeeded') {
        const url = httpsMedia(result.image_urls?.[0]);
        if (url) return url;
        throw Error('图片任务 '+pending.id+' 已完成，但成品链接暂不可用。');
      }
      if (['failed','expired','cancelled','canceled'].includes(result.status)) {
        pending.terminal = true;
        const detail=result.error?.message??result.error??result.message;
        const explanation=typeof detail==='string' ? '：'+detail.replaceAll(service.key,'[密钥已隐藏]').slice(0,240) : '';
        throw Error('图片任务 '+pending.id+' 未完成'+explanation+'。');
      }
      onStatus?.('任务 '+pending.id+(result.status==='running'?' 正在生成':' 等待供应商返回结果'));
      await new Promise(resolve => setTimeout(resolve,2500));
    }
    throw Error('图片仍在生成，再次点击生成可继续查询原任务。');
  }

  const maxVideoReferenceImages=9;
  async function submitVideo(service, prompt, ratio, references, duration, referenceVideo, firstFrame) {
    const images=firstFrame?[]:[...new Set(references.filter(Boolean))];
    if(images.length>maxVideoReferenceImages)throw Error('每段视频最多支持 '+maxVideoReferenceImages+' 张参考图，请减少选择。');
    const content = [{type:'text', text:prompt}, ...images.map(url=>({type:'image_url',role:'reference_image',image_url:{url}}))];
    if(firstFrame)content.push({type:'image_url',role:'first_frame',image_url:{url:firstFrame}});
    else if(referenceVideo)content.push({type:'video_url',role:'reference_video',video_url:{url:referenceVideo}});
    const payload = {model:service.model, content, ratio, duration};
    if(/seedance/i.test(service.model))payload.return_last_frame=true;
    if(service.star) Object.assign(payload,{model_key:service.model,resolution:'720p',generate_audio:true});
    const path = service.star ? 'generations' : 'contents/generations/tasks';
    const response = await request(service,path,payload);
    const result = response.data ?? response;
    const id = result.id ?? result.task_id;
    if (!id) throw Error('服务未返回视频任务编号，请先核对供应商任务记录。');
    return id;
  }
  async function queryVideo(service, id) {
    const path = service.star ? 'tasks/' : 'contents/generations/tasks/';
    const response = await request(service,path+encodeURIComponent(id));
    const result = response.data ?? response;
    const url = httpsMedia(result.content?.video_url || result.video_url);
    if (url) return {url,tailFrameUrl:httpsMedia(result.content?.last_frame_url||result.last_frame_url)};
    if (['failed','expired','cancelled','canceled'].includes(result.status)) return {failed:true};
    return {};
  }
  return {maxVideoReferenceImages,configure,catalog,image,submitVideo,queryVideo,httpsMedia};
})();
