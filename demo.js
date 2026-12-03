'use strict';
const $ = id => document.getElementById(id);
const stepButtons = [...document.querySelectorAll('[data-step]')];
const filters = [...document.querySelectorAll('[data-type]')];
const episodeButtons = [...document.querySelectorAll('[data-episode]')];
const assets = {
  角色: {id: 'traveler', name: '旅人', englishName: 'Alex Bennett', description: '深色长外套，来到站台等车。'},
  场景: {id: 'station', name: '郊外车站', description: '清晨的空站台，远山与低角度晨光。'},
  道具: {id: 'letter', name: '未拆封的信', description: '奶白色信封，封口留有红色火漆。'}
};
const sample = {
  title: '车站来信',
  summary: '天亮前，一位旅人带着未拆封的信，来到郊外车站等车。',
  shots: [
    {start: 0, end: 3, action: '远景建立山间站台。旅人从左侧走入。'},
    {start: 3, end: 6, action: '镜头推近。旅人停下，握住信封，望向轨道。'}
  ],
  characters: [assets.角色],
  scenes: [assets.场景],
  objects: [assets.道具],
  audio_cues: [{start: 4.5, end: 6, speaker: '旅人', text: '我赶上了。', english: 'I made it.'}]
};
const timetable = {id: 'timetable', name: '站台时刻表', description: '站台边的深色时刻表牌。'};
const sequel = {
  ...sample,
  title: '站台等候',
  summary: '旅人留在同一座车站，确认时刻表后静等列车。',
  shots: [
    {start: 0, end: 3, action: '@旅人走到@郊外车站的@站台时刻表前。'},
    {start: 3, end: 6, action: '@旅人转身看向远处的轨道，等待列车。'}
  ],
  objects: [timetable],
  audio_cues: [{start: 4.5, end: 6, speaker: '旅人', text: '车快到了。', english: 'The train is almost here.'}]
};
const episodes = [sample,sequel].map(source=>({source,analysis:null,unlocked:0,video:false,prompt:null,parsing:false,assetJob:false,videoJob:false}));
const state = {step:0, episode:0, type:'角色'};
const pictures = new Map();
const generatedPictures = new Map();
const pendingPictures = new Map();
let assetBatchRunning=false;
const mediaServices = {image:null, video:null};
const pictureReady = asset => pictures.has(asset.id) && (!mediaServices.image || generatedPictures.has(asset.id));
const currentEpisode = () => episodes[state.episode];
const sampleAssets = source => [...source.characters,...source.scenes,...source.objects];
const assetTitle = asset => asset.englishName||asset.name;
let textService = null;
const delay = () => new Promise(resolve => setTimeout(resolve, 450));
const viewNames = ['source', 'assets', 'editor'];
const dimensions = {'16:9': [640, 360], '9:16': [360, 640], '1:1': [480, 480]};
const palettes = {
  source: ['#293c57', '#e6ad84', '#fff0c4', '#41556a', '#182838', '#aa8463'],
  warm: ['#352c43', '#f6ad68', '#fff1b3', '#754647', '#322637', '#d38e58'],
  cool: ['#142132', '#63899c', '#c4edf0', '#36586b', '#111f2c', '#537481']
};
const stationStill = new Image();
const redrawStill = new Image();
const characterSheet = new Image();
let sourceAnimation = 0, compareAnimation = 0;

function showStep(step) {
  const ep = currentEpisode();
  if (step < 0 || step > ep.unlocked) return;
  state.step = step;
  viewNames.forEach((name, i) => { $(name).hidden = i !== step; });
  stepButtons.forEach((button, i) => {
    button.disabled = i > ep.unlocked;
    button.classList.toggle('current',i===step);
    if (i === step) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  $('back').hidden = step === 0;
  $('next').hidden = step === 2;
  $('next').disabled = ep.unlocked <= step;
  $('next').textContent=step===1?'下一步 · 准备对白':'下一步';
  $('worksSettings').hidden=step!==0;
  $('clipSettings').hidden=step!==2;
  $('clipListTitle').hidden=$('clipListItem').hidden=step!==2;
  if (step === 1) showAsset();
  if (step === 2) {
    updatePrompt();
    renderVideoReferences();
    drawScene($('originalFrame'), 'source',state.episode===1?2:0);
    previewVideo();
  }
}
function showEpisode(index) {
  state.episode = index;
  state.type = '角色';
  const ep=currentEpisode();
  episodeButtons.forEach((button,i)=>{
    button.classList.toggle('selected',i===index);
    button.setAttribute('aria-pressed',String(i===index));
  });
  $('parse').disabled=ep.parsing;
  $('generateAssets').disabled=ep.assetJob;
  $('generateVideo').disabled=ep.videoJob;
  $('videoStatus').textContent=ep.videoMessage||'';
  $('json').hidden=true;
  $('jsonToggle').disabled=$('downloadAnalysis').disabled=!ep.analysis;
  $('parseBadge').textContent=ep.analysis?'✓ 已生成 JSON 资产':'等待解析';
  $('json').textContent=ep.analysis?JSON.stringify(ep.analysis,null,2):'';
  $('parseStatus').textContent=ep.parsing?'正在解析…':ep.analysis?'已生成本集解析 JSON。':
    '已载入《'+ep.source.title+'》。点击「解析原片」查看镜头与资产。';
  $('episodeCaption').textContent='第 '+(index+1)+' 集 · '+ep.source.title+'　6.0s';
  $('clipCaption').textContent=ep.source.title+'　0.0s – 6.0s';
  drawScene($('sourceFrame'),'source',index===1?2:0);
  showStep(0);
}
function setSize(canvas, ratio) {
  [canvas.width, canvas.height] = dimensions[ratio];
}
function polygon(ctx, points, fill) {
  ctx.beginPath();
  points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}
function ellipse(ctx, x, y, width, height, color) {
  ctx.beginPath();
  ctx.ellipse(x, y, width, height, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
function envelope(ctx, x, y, width) {
  const height = width * .62;
  ctx.fillStyle = '#f2ddba';
  ctx.fillRect(x, y, width, height);
  polygon(ctx, [[x, y], [x + width / 2, y + height * .64], [x + width, y]], '#d9b98f');
  ellipse(ctx, x + width / 2, y + height * .61, width * .068, width * .064, '#923f33');
}
function traveler(ctx, x, y, scale, color, costume=false, view=0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if(costume&&view===1)ctx.scale(.62,1);
  if(!costume)ellipse(ctx, 0, 2, 37, 7, '#1b1a27');
  polygon(ctx, [[-16,-50],[17,-50],[17,0],[6,0],[0,-31],[-5,0],[-18,0]], '#282538');
  polygon(ctx, [[-14,-91],[-5,-93],[0,-88],[5,-93],[15,-90],[25,-33],[-24,-34]], color);
  if(costume){
    for(const side of [-1,1]){
      if(view===1&&side===1)continue;
      polygon(ctx,[[side*13,-88],[side*24,-84],[side*30,-45],[side*22,-44]],color);
      ellipse(ctx,side*26,-43,4,5,'#c18e79');
    }
  }else{
    ellipse(ctx, 0, -105, 13, 16, '#c18e79');
    ellipse(ctx, -2, -114, 13, 9, '#362531');
    polygon(ctx, [[13,-85],[29,-66],[34,-70],[25,-90]], color);
    envelope(ctx, 25, -80, 19);
  }
  ctx.restore();
}
function paintStill(canvas,image,{anchor=.5,zoom=1,filter='none',contain=false}={}){
  if(!image.naturalWidth)return false;
  const ctx=canvas.getContext('2d');
  const w=canvas.width,h=canvas.height;
  const scale=(contain?Math.min:Math.max)(w/image.naturalWidth,h/image.naturalHeight)*zoom;
  const sw=image.naturalWidth*scale,sh=image.naturalHeight*scale;
  ctx.save();
  ctx.fillStyle=contain?'#fff':'#0b0b0b';
  ctx.fillRect(0,0,w,h);
  ctx.filter=filter;
  ctx.drawImage(image,(w-sw)*anchor,(h-sh)*.5,sw,sh);
  ctx.restore();
  return true;
}
function drawScene(canvas, look, time = 0, withTraveler = true) {
  const progress=Math.min(Math.max(time,0),6)/6;
  const filter=look==='cool'?'saturate(.75) hue-rotate(11deg) contrast(1.13)':
    look==='warm'?'sepia(.14) saturate(1.17) contrast(1.09)':'none';
  const still=look==='source'||!withTraveler||!redrawStill.naturalWidth?stationStill:redrawStill;
  if(paintStill(canvas,still,{
    anchor:withTraveler ? .42+progress*.075 : 1,
    zoom:withTraveler ? 1+progress*.075 : 2.05,
    filter
  }))return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const [sky, horizon, sun, hills, ground, lit] = palettes[look];
  const gradient = ctx.createLinearGradient(0, 0, 0, h * .76);
  gradient.addColorStop(0, sky);
  gradient.addColorStop(1, horizon);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
  ellipse(ctx, w * .7, h * (.34 - time * .005), Math.min(w,h) * .105, Math.min(w,h) * .105, sun);
  polygon(ctx, [[0,h*.63],[0,h*.48],[w*.16,h*.35],[w*.33,h*.44],[w*.48,h*.31],[w*.7,h*.49],[w,h*.39],[w,h*.65]], hills);
  polygon(ctx, [[0,h*.63],[w*.42,h*.57],[w,h*.6],[w,h],[0,h]], ground);
  polygon(ctx, [[0,h*.73],[w,h*.62],[w,h*.65],[0,h*.8]], lit);
  polygon(ctx, [[0,h*.87],[w,h*.69],[w,h*.71],[0,h*.9]], '#8a8391');
  polygon(ctx, [[0,h*.96],[w,h*.73],[w,h*.745],[0,h*.99]], '#8a8391');
  const column = w * .2;
  ctx.fillStyle = ground;
  ctx.fillRect(column, h*.4, w*.018, h*.28);
  ctx.fillRect(column + w*.14, h*.4, w*.018, h*.265);
  polygon(ctx, [[column-w*.04,h*.43],[column+w*.18,h*.41],[column+w*.15,h*.37],[column-w*.01,h*.37]], ground);
  if (withTraveler) traveler(ctx, w * (.41 + Math.min(time,3)*.045), h*.76, h/390, look==='cool'?'#2f465a':'#5b3940');
}
function showAsset() {
  const ep=currentEpisode();
  const card = state.type==='道具'?ep.source.objects[0]:assets[state.type];
  const owner=pictures.get(card.id);
  $('assetName').textContent = assetTitle(card);
  $('originalAssetName').textContent=card.englishName?card.name:'';
  $('assetDescription').textContent = card.description;
  const canvas = $('assetFrame');
  $('originalAsset').hidden = state.type!=='角色';
  $('assetCard').classList.toggle('character-card',state.type==='角色');
  $('demoAssets').classList.toggle('character-assets',state.type==='角色');
  $('demoAddAsset').textContent='＋ 新增'+state.type;
  if(state.type==='角色')drawScene($('originalAssetFrame'),'source',state.episode===1?2:0.8);
  const generated = $('generatedAsset');
  const url = generatedPictures.get(card.id);
  generated.hidden = !url;
  generated.alt = assetTitle(card)+'主图';
  if (url && generated.getAttribute('src')!==url) generated.src=url;
  if (!url) generated.removeAttribute('src');
  canvas.hidden = owner===undefined || Boolean(url);
  $('waitingArt').hidden = owner!==undefined;
  $('assetStatus').textContent=ep.assetJob?'正在准备本集缺少的主图…':owner===undefined?'待生成主图。':
    owner!==state.episode?'已复用第 '+(owner+1)+' 集的主图。':'本集主图已就绪。';
  if(ep.assetError) $('assetStatus').textContent=ep.assetError;
  $('generateAssets').disabled=assetBatchRunning||sampleAssets(ep.source).every(pictureReady);
  canvas.setAttribute('aria-label', assetTitle(card) + '演示主图');
  filters.forEach(button=>{
    const selected=button.dataset.type===state.type;
    button.classList.toggle('selected',selected);
    button.setAttribute('aria-pressed',String(selected));
  });
  if (owner===undefined || url) return;
  setSize(canvas, $('imageRatio').value);
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  if (state.type === '场景') {
    drawScene(canvas, $('style').value, 0, false);
    return;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  if (state.type === '道具') {
    const width = Math.min(w,h) * .53;
    if(card.id==='letter')envelope(ctx, (w - width)/2, h * .35, width);
    else{
      ctx.fillStyle='#384155';
      ctx.fillRect((w-width)/2,h*.29,width,h*.42);
      ctx.fillStyle='#efdfc3';
      for(let i=0;i<4;i++)ctx.fillRect((w-width)/2+width*.12,h*(.37+i*.075),width*.76,Math.max(2,h*.018));
    }
    return;
  }
  if(paintStill(canvas,characterSheet,{contain:true}))return;
  const coat= $('style').value==='cool'?'#2f465a':'#5b3940';
  const radius=Math.min(w*.12,h*.12);
  for(const [index,row] of [0.26,0.73].entries()){
    ellipse(ctx,w*.2,h*row+radius*.8,radius*1.43,radius*.58,coat);
    ellipse(ctx,w*.2,h*row,radius*(index?.72:1),radius*1.15,'#c18e79');
    ellipse(ctx,w*.2+radius*(index?.25:0),h*row-radius*.62,radius*(index?.78:1.03),radius*.59,'#362531');
  }
  const scale=Math.min(w/385,h/114);
  [.50,.70,.90].forEach((column, index) => {
    traveler(ctx,w*column,h*.91,scale,coat,true,index);
  });
}
function updatePrompt() {
  const ep=currentEpisode();
  if(ep.prompt!==null){$('prompt').value=ep.prompt;highlightPrompt();return}
  const parsedSample=ep.analysis||ep.source;
  const cue = parsedSample.audio_cues[0];
  const line = $('language').value === 'en' ? cue.english : cue.text;
  const style = $('style').selectedOptions[0].textContent;
  const actor=assetTitle(assets.角色);
  $('prompt').value = [
    '场景：@郊外车站 · 清晨',
    '风格：' + style + ' · 画面比例 ' + $('videoRatio').value,
    ...parsedSample.shots.map((shot, index) =>
      '镜头' + (index + 1) + '（' + shot.start + '–' + shot.end + ' 秒）：' + shot.action.replace(/@?旅人/g,'@'+actor)),
    '对白：@'+actor+' · ' + line
  ].join('\n');
  highlightPrompt();
}
function highlightPrompt(){
  $('roleMirror').innerHTML=$('prompt').value.replace(/[&<>]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[char])
    .replace(/@(?:Alex Bennett|郊外车站|未拆封的信|站台时刻表)/g,'<mark>$&</mark>')+'\n';
}
function renderVideoReferences(){
  $('videoReferences').innerHTML='<button class="ref-add" data-demo-tool="refs">＋</button>'+
    referenceOptions().map(({asset,ready})=>'<div class="ref-tile"><small>'+assetTitle(asset)+(ready?'':' · 待生成')+'</small></div>').join('');
}
function referenceOptions(){
  const source=currentEpisode().source;
  return [['角色',source.characters],['场景',source.scenes],['道具',source.objects]].flatMap(([type,items])=>
    items.map(asset=>({type,asset,ready:mediaServices.video ? Boolean(mediaProviders.httpsMedia(generatedPictures.get(asset.id))) : pictures.has(asset.id)})));
}
function referenceDialog(confirm){
  const choices=referenceOptions().map(({type,asset,ready})=>
    '<label class="ref"><input type="checkbox" value="'+asset.id+'" '+(ready?'checked':'disabled')+'> '+type+' · '+assetTitle(asset)+(ready?'':' · 待生成')+'</label>').join('');
  openDemoDialog(confirm?'提交视频转绘':'参考素材','<div class="stack" id="demoReferenceOptions">'+choices+'</div>'+
    (confirm?'<p class="note">'+(mediaServices.video?'提交至已配置的视频服务，由供应商计费。参考图需使用真实生图返回的 HTTPS 链接。':'使用所选参考图生成演示片段。')+'</p><button id="confirmDemoVideo" class="primary">使用提示词和参考图生成</button><p id="demoReferenceStatus" role="status"></p>':''));
  if(confirm)$('confirmDemoVideo').onclick=generateDemoVideo;
}
function setTextService(service) {
  textService = service;
  $('parse').textContent = service ? '调用文本解析（计费）' : '解析原片 · 生成 JSON';
  $('parse').disabled = currentEpisode().parsing;
  $('parseStatus').textContent = service ? '已配置文本服务，可调用接口整理样例。' : '可点击「解析原片」查看预置结果。';
}
async function analyzeSample({endpoint, model, key},sample) {
  const star = endpoint.hostname === 'ai-tools.xingyao-mcn.cn';
  const headers = {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'};
  if (star) {
    headers.Accept = 'text/event-stream';
    headers['Idempotency-Key'] = crypto.randomUUID();
  }
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({model, stream: star, messages: [
        {role: 'system', content: '根据用户提供的演示样例原片观察，润色 summary 及两条镜头 action。保留镜头和对白事实，action 用中文，人物、场景和道具名用 @ 标注。返回 JSON 对象，只含 summary 字符串、actions 两个字符串组成的数组、english 字符串（原台词英文翻译）。'},
        {role: 'user', content: JSON.stringify(sample)}
      ]}),
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(90000)
    });
  } catch (error) {
    throw Error(error.name === 'TimeoutError' ? '文本接口响应超时。请核对供应商任务状态后再试。'
      : '浏览器无法连接文本接口。请检查地址、网络，以及服务商是否允许网页跨域访问。');
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw Error('文本接口鉴权失败，请检查密钥与模型权限。');
    throw Error('文本接口请求失败（HTTP ' + response.status + '）。');
  }
  let raw;
  try {
    raw = response.headers.get('content-type')?.includes('text/event-stream')
      ? extractTextStream(await response.text())
      : (await response.json())?.choices?.[0]?.message?.content;
  } catch {
    throw Error('文本响应未完整返回，请检查供应商任务状态。');
  }
  let analysis;
  try { analysis = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, '')); } catch {}
  const valid = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 1500 && !value.includes(key);
  if (!valid(analysis?.summary) || !valid(analysis.english) ||
    !Array.isArray(analysis.actions) || analysis.actions.length !== sample.shots.length || !analysis.actions.every(valid)) {
    throw Error('文本模型未返回完整的解析 JSON。');
  }
  return {...sample, summary: analysis.summary,
    shots: sample.shots.map((shot, i) => ({...shot, action: analysis.actions[i]})),
    audio_cues: [{...sample.audio_cues[0], english: analysis.english}]};
}
function extractTextStream(body) {
  let answer = '', complete = false;
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data) continue;
    if (data === '[DONE]') { complete = true; break; }
    const event = JSON.parse(data);
    if (event.error) throw Error('文本任务失败');
    const choice = event.choices?.[0];
    if (typeof choice?.delta?.content === 'string') answer += choice.delta.content;
    if (choice?.finish_reason === 'stop') complete = true;
    else if (choice?.finish_reason) throw Error('文本输出被截断');
  }
  if (!complete) throw Error('文本输出未完成');
  return answer;
}
function animate(draw, onEnd) {
  const start = performance.now();
  function frame(now) {
    const time = Math.min((now - start) / 1000, 6);
    draw(time);
    if (time < 6) requestAnimationFrame(frame);
    else onEnd();
  }
  requestAnimationFrame(frame);
}
function previewVideo() {
  const canvas = $('redrawFrame');
  const ep=currentEpisode();
  const video = $('generatedVideo');
  const url = ep.videoUrl;
  canvas.hidden = !ep.video || Boolean(url);
  if (video.getAttribute('src') !== (url || null)) {
    video.pause();
    if (url) video.src=url;
    else video.removeAttribute('src');
  }
  video.hidden=!url;
  $('waitingVideo').hidden = ep.video;
  $('playCompare').disabled = !ep.video||!!compareAnimation;
  $('refreshDemo').disabled=(!ep.video&&!ep.videoTask)||ep.videoJob;
  $('generateVideo').disabled=ep.videoJob||Boolean(ep.videoTask);
  $('videoStatus').textContent=ep.videoMessage||'';
  $('demoHistory').textContent=url?'供应商视频 · 生成完成':ep.video?'演示版本 1 · 生成完成':ep.videoTask?'已提交任务 '+ep.videoTask.id:'尚无版本';
  if (!ep.video || url) return;
  setSize(canvas, $('videoRatio').value);
  drawScene(canvas, $('style').value);
}

$('json').textContent = JSON.stringify(sample, null, 2);
$('redrawFrame').hidden = true;
drawScene($('sourceFrame'), 'source');
stepButtons.forEach(button => button.addEventListener('click', () => showStep(Number(button.dataset.step))));
episodeButtons.forEach(button => button.addEventListener('click', () => showEpisode(Number(button.dataset.episode))));
filters.forEach(button => button.addEventListener('click', () => { state.type = button.dataset.type; showAsset(); }));
$('next').onclick = () => showStep(state.step + 1);
$('back').onclick = () => showStep(state.step - 1);
$('parse').onclick = async () => {
  const service = textService;
  const ep=currentEpisode();
  ep.parsing=true;
  $('parse').disabled = true;
  $('parseStatus').textContent = service ? '正在请求文本服务…' : '正在载入演示解析…';
  try {
    if (!service) await delay();
    const result = service ? await analyzeSample(service,ep.source) : ep.source;
    if (service !== textService) return;
    const reuse=(rows)=>rows.map(asset=>({...asset,reuseAssetId:pictures.has(asset.id)&&episodes[pictures.get(asset.id)]!==ep?asset.id:null}));
    ep.analysis={...result,characters:reuse(result.characters),scenes:reuse(result.scenes),objects:reuse(result.objects)};
    const reused=sampleAssets(ep.analysis).filter(asset=>asset.reuseAssetId).length;
    ep.unlocked=Math.max(ep.unlocked,sampleAssets(result).some(asset=>pictures.has(asset.id))?2:1);
    if(ep!==currentEpisode())return;
    $('json').textContent = JSON.stringify(ep.analysis, null, 2);
    $('jsonToggle').disabled=$('downloadAnalysis').disabled=false;
    $('parseBadge').textContent='✓ 已生成 JSON 资产';
    $('parseStatus').textContent = (service ? '文本解析完成' : '演示解析完成') + ' · 2 个镜头 · 1 个角色 · 1 个场景 · 1 个道具'+(reused?' · 复用 '+reused+' 项资产':'');
    showStep(state.step);
  } catch (error) {
    if (service === textService&&ep===currentEpisode()) $('parseStatus').textContent = error.message;
  } finally {
    ep.parsing=false;
    if(ep===currentEpisode())$('parse').disabled=false;
  }
};
$('generateAssets').onclick = async () => {
  if(assetBatchRunning)return;
  const index=state.episode,ep=currentEpisode(),service=mediaServices.image;
  const ratio=$('imageRatio').value;
  const style=$('style').selectedOptions[0].textContent;
  assetBatchRunning=ep.assetJob=true;
  ep.assetError='';
  showAsset();
  try {
    if (!service) await delay();
    for(const asset of sampleAssets(ep.source)) {
      if(service ? generatedPictures.has(asset.id) : pictures.has(asset.id)) continue;
      if(service) {
        const pending=pendingPictures.get(asset.id);
        const task=pending?.service===service&&!pending.terminal ? pending :
          {service,order:crypto.randomUUID(),prompt:asset.name+'。'+asset.description+'。'+style+'，画面比例 '+ratio,ratio};
        pendingPictures.set(asset.id,task);
        generatedPictures.set(asset.id,await mediaProviders.image(service,task.prompt,task.ratio,task));
        pendingPictures.delete(asset.id);
      }
      pictures.set(asset.id,index);
    }
  } catch(error) {
    ep.assetError=error.message;
  } finally {
    assetBatchRunning=ep.assetJob=false;
    if(sampleAssets(ep.source).some(asset=>pictures.has(asset.id)))ep.unlocked=2;
    if(state.step===1)showStep(1);
    if(state.step===2)renderVideoReferences();
  }
};
$('generateVideo').onclick = () => referenceDialog(true);
async function generateDemoVideo(){
  const prompt=$('prompt').value.trim();
  if (!prompt) {
    $('demoReferenceStatus').textContent = '请先填写视频提示词。';
    return;
  }
  const selected=[...$('demoReferenceOptions').querySelectorAll('input:checked:not(:disabled)')];
  if(!selected.length){
    $('demoReferenceStatus').textContent='请勾选至少一张可用参考图。';
    return;
  }
  const ep=currentEpisode(), service=mediaServices.video;
  if(ep.videoJob||ep.videoTask)return;
  const refs=selected.map(item=>mediaProviders.httpsMedia(generatedPictures.get(item.value)));
  ep.videoJob=true;
  $('generateVideo').disabled=true;
  $('demoDialog').close();
  const update = message => {
    ep.videoMessage=message;
    if(ep===currentEpisode())previewVideo();
  };
  update(service?'正在提交视频任务…':'正在准备演示新片…');
  try {
    if(service) {
      const id=await mediaProviders.submitVideo(service,prompt,$('videoRatio').value,refs);
      ep.videoTask={id,service};
      update('已提交任务 '+id+'，点击「刷新任务」查询结果。');
    } else {
      await delay();
      ep.videoUrl='';
      ep.video=true;
      update('演示新片已就绪，使用 '+selected.length+' 张参考图。');
    }
  } catch(error) {
    update(error.message);
  } finally {
    ep.videoJob=false;
    if(ep===currentEpisode())previewVideo();
  }
}
$('playSource').onclick = () => {
  if (sourceAnimation) return;
  const ep=currentEpisode();
  sourceAnimation = 1;
  $('playSource').disabled = true;
  animate(time => {if(ep===currentEpisode())drawScene($('sourceFrame'), 'source', time)}, () => {
    sourceAnimation = 0;
    $('playSource').disabled = false;
  });
};
$('playCompare').onclick = () => {
  if (compareAnimation) return;
  const ep=currentEpisode();
  compareAnimation = 1;
  $('playCompare').disabled = true;
  animate(time => {
    if(ep!==currentEpisode())return;
    if($('sync').checked)drawScene($('originalFrame'), 'source', time);
    drawScene($('redrawFrame'), $('style').value, time);
  }, () => {
    compareAnimation = 0;
    $('playCompare').disabled = !currentEpisode().video;
  });
};
$('prompt').oninput = () => { currentEpisode().prompt=$('prompt').value;highlightPrompt(); };
$('prompt').onscroll=()=>{$('roleMirror').scrollTop=$('prompt').scrollTop;};
for (const id of ['language','style','imageRatio','videoRatio']) {
  $(id).onchange = () => { updatePrompt(); showAsset(); previewVideo(); };
}

const toolGlyphs={
  episodes:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16m4-11 5 3-5 3Z"/>',
  upload:'<path d="M12 16V4m-4 4 4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  batch:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 5 9 5 9-5"/>',
  refs:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1"/><path d="m3 17 5-4 3 3 4-5 6 7"/>',
  people:'<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="9" r="3"/><path d="M6 19a6 6 0 0 1 12 0"/>',
  scene:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 16 6-6 5 5 2-2 5 5"/><circle cx="16" cy="8" r="1"/>',
  object:'<path d="m12 3 9 5v8l-9 5-9-5V8l9-5Zm-9 5 9 5 9-5m-9 5v8"/>',
  bills:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6"/>',
  settings:'<path d="M4 7h6m4 0h6M4 17h10m4 0h2M14 5v4h-4V5Zm4 10v4h-4v-4Z"/>'
 };
function dockButton(action,label,icon,extra=''){
  return '<button class="dock-tool" data-demo-tool="'+action+'" aria-label="'+label+'" data-tooltip="'+label+'" '+extra+'>'+
    '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+toolGlyphs[icon]+'</svg></button>';
}
function openDemoDialog(title,content){
  $('demoModal').innerHTML='<h2>'+title+'</h2>'+content;
  if(!$('demoDialog').open)$('demoDialog').showModal();
}
$('demoTools').innerHTML=
  dockButton('episodes','剧集列表','episodes','aria-pressed="true"')+dockButton('upload','上传剧集','upload')+
  dockButton('batch','批量工具','batch')+
  '<div class="dock-assets">'+dockButton('角色','角色资产','people')+dockButton('场景','场景资产','scene')+
  dockButton('道具','道具资产','object')+'</div>'+dockButton('bills','星核账单','bills')+
  '<div class="dock-settings">'+dockButton('settings','模型设置','settings')+'</div>';
document.addEventListener('click',event=>{
  const trigger=event.target.closest('[data-demo-tool]');
  const action=trigger?.dataset.demoTool;
  if(!action)return;
  if(action==='episodes'){
    const collapsed=$('work').classList.toggle('episodes-collapsed');
    trigger.setAttribute('aria-pressed',String(!collapsed));
  }else if(action==='settings'){
    $('dialog').showModal();
  }else if(action==='refs'){
    referenceDialog(false);
  }else if(action==='batch'){
    openDemoDialog('批量工具','<div class="stack"><button id="demoBatchParse">解析两集样例</button><button id="demoBatchImages">批量生成本集图片</button></div>');
    $('demoBatchParse').onclick=()=>{
      for(const ep of episodes){
        ep.analysis=ep.source;
        ep.unlocked=Math.max(ep.unlocked,sampleAssets(ep.source).some(asset=>pictures.has(asset.id))?2:1);
      }
      $('demoDialog').close();
      showEpisode(state.episode);
      $('parseStatus').textContent='两集样例均已生成解析 JSON。';
    };
    $('demoBatchImages').onclick=()=>{
      if(currentEpisode().unlocked<1){
        openDemoDialog('批量工具','<p>请先解析本集。</p>');
        return;
      }
      $('demoDialog').close();
      showStep(1);
      $('generateAssets').click();
    };
  }else if(Object.hasOwn(assets,action)){
    state.type=action;
    if(currentEpisode().unlocked<1){
      openDemoDialog(action+'资产','<p>请先解析本集样例。</p>');
      return;
    }
    showStep(1);
  }else if(action==='bills'){
    openDemoDialog('星核账单','<p>图片和视频演示无需积分。</p>');
  }else{
    openDemoDialog(action==='upload'?'上传剧集':'新增资产','<p>公开体验使用内置的两集样例。可切换剧集查看资产和分镜。</p>');
  }
});
const companyServices = [
  ['image','图片','/openapi/v1','image_gpt'],
  ['video','视频','/openapi/v1/seedance',''],
  ['text','文本','/openapi/text/overseas/v1','']
];
for(const [kind,label,path,defaultModel] of companyServices){
  const isImage=kind==='image';
  const panel=$(kind+'Panel');
  panel.innerHTML='<h3>'+label+'供应商与模型</h3><form class="stack">'+
    '<label class="field">'+label+' API 基础地址<input name="base" type="url" value="https://ai-tools.xingyao-mcn.cn'+path+'" required></label>'+
    '<label class="field">API Key<input name="key" type="password" autocomplete="off" spellcheck="false" required></label>'+
    '<label class="field">'+(isImage?'可用模型与线路':'可用模型')+'<select name="catalog"><option value="">填写 Key 后刷新模型目录</option></select></label>'+
    '<button type="button" data-refresh>刷新模型目录</button>'+
    '<details class="fold"><summary>高级设置</summary><div class="stack">'+
    '<label class="field">手动模型编码<input name="model" value="'+defaultModel+'"></label>'+
    (isImage?'<label class="field">星核线路 ID<input name="route" type="number" min="1" step="1"></label>':'')+
    '</div></details>'+
    '<div class="settings-save"><button type="submit" class="primary">应用配置</button> <button type="button" data-clear hidden>恢复演示</button></div>'+
    '</form><p class="note" role="status">当前使用'+label+'演示服务。</p>'+
    '<p class="note">密钥仅保留在当前页面，刷新后清除。接口须允许网页跨域访问，真实调用由供应商计费。</p>';
  const form=panel.querySelector('form'), status=panel.querySelector('[role="status"]');
  const clear=panel.querySelector('[data-clear]'), refresh=panel.querySelector('[data-refresh]');
  const choices=form.elements.catalog;
  const read=()=>Object.fromEntries([...new FormData(form)].map(([name,value])=>[name,value.trim()]));
  let rows=[];
  const choose=()=>{
    const row=choices.value===''?null:rows[Number(choices.value)];
    if (!row) return;
    form.elements.model.value=row.model;
    if(isImage) form.elements.route.value=row.route??'';
  };
  choices.onchange=choose;
  const resetCatalog=()=>{
    choices.replaceChildren(new Option('刷新模型目录后选择',''));
    rows=[];
    if(isImage)form.elements.route.value='';
  };
  for(const name of ['base','key']){
    form.elements[name].addEventListener('input',resetCatalog);
  }
  refresh.onclick=async()=>{
    const draft=read();
    refresh.disabled=true;
    status.textContent='正在读取账号模型目录…';
    try{
      const result=await mediaProviders.catalog(kind,draft);
      const current=read();
      if(current.base!==draft.base||current.key!==draft.key){
        status.textContent='地址或密钥已修改，请重新刷新模型目录。';
        return;
      }
      rows=result;
      choices.replaceChildren(new Option(rows.length?'请选择':'当前账号没有可用模型',''));
      rows.forEach((row,index)=>choices.add(new Option(
        [...new Set([row.name,row.model,isImage&&(row.line||row.route)].filter(Boolean))].join(' · '),String(index))));
      const matching=rows.filter(row=>row.model===current.model);
      const selected=matching.find(row=>row.route!=null&&String(row.route)===current.route)||
        (matching.length===1?matching[0]:rows.length===1?rows[0]:null);
      if(selected){choices.value=String(rows.indexOf(selected));choose();}
      status.textContent=rows.length?'已读取 '+rows.length+' 项，请选择后应用配置。':'当前账号没有可用模型。';
    }catch(error){status.textContent=error.message;}
    finally{refresh.disabled=false;}
  };
  const update=service=>{
    if(kind==='text')setTextService(service);
    else mediaServices[kind]=service;
    if(!service){
      form.elements.key.value='';
      resetCatalog();
    }
    clear.hidden=!service;
    status.textContent=service?'密钥已应用 · '+service.model+' · '+new URL(service.endpoint).hostname:'当前使用'+label+'演示服务。';
    if(kind!=='text')$(kind+'ModelChoice').options[0].textContent=service?.model||'演示'+label+'模型';
    if(kind==='video'){
      $('activeVideoModel').textContent=service?.model||'演示视频模型';
      $('videoCost').textContent=service?'调用由供应商计费':'演示无需积分';
      renderVideoReferences();
    }else if(kind==='image'&&state.step===1)showAsset();
  };
  form.onsubmit=event=>{
    event.preventDefault();
    try{update(mediaProviders.configure(kind,read()));}
    catch(error){status.textContent=error.message==='Invalid URL'?'请输入有效的 HTTPS 基础地址。':error.message;}
  };
  clear.onclick=()=>update(null);
}
for(const tab of document.querySelectorAll('[data-model-tab]')){
  tab.onclick=()=>{
    for(const item of document.querySelectorAll('[data-model-tab]')){
      item.setAttribute('aria-selected',String(item===tab));
      $(item.dataset.modelTab+'Panel').hidden=item!==tab;
    }
  };
}
$('jsonToggle').onclick=()=>{
  $('json').hidden=!$('json').hidden;
  $('jsonToggle').textContent=$('json').hidden?'查看 JSON 结构':'收起 JSON 结构';
};
$('projectName').oninput=()=>{$('title').textContent=$('projectName').value.trim()||'未命名作品';};
$('refreshDemo').onclick=async()=>{
  const ep=currentEpisode(),task=ep.videoTask;
  if(!task) {
    $('videoStatus').textContent=ep.videoUrl?'视频已生成。':'演示任务已生成。';
    return;
  }
  ep.videoJob=true;
  previewVideo();
  try {
    const result=await mediaProviders.queryVideo(task.service,task.id);
    ep.videoMessage='任务 '+task.id+' 尚未完成，可以稍后刷新。';
    if(result.url || result.failed) {
      ep.videoTask=null;
      ep.videoMessage=result.failed?'视频任务失败，请在供应商后台核对任务 '+task.id+'。':'新片已生成，可播放对照。';
      if(result.url){ep.videoUrl=result.url;ep.video=true;}
    }
  }catch(error){ep.videoMessage=error.message;}
  finally {
    ep.videoJob=false;
    if(ep===currentEpisode())previewVideo();
  }
};
$('assetDetails').onclick=()=>{
  openDemoDialog($('assetName').textContent,'<p id="detailsDescription"></p>');
  $('detailsDescription').textContent=$('assetDescription').textContent;
};
$('downloadAnalysis').onclick=()=>{
  const analysis=currentEpisode().analysis;
  if(!analysis)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(analysis,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download=analysis.title+'.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
stationStill.addEventListener('load',()=>{
  drawScene($('sourceFrame'),'source',state.episode===1?2:0);
  if(state.step===1)showAsset();
  if(state.step===2){
    drawScene($('originalFrame'),'source',state.episode===1?2:0);
    previewVideo();
  }
});
characterSheet.addEventListener('load',()=>{if(state.step===1&&state.type==='角色')showAsset()});
redrawStill.addEventListener('load',()=>{if(state.step===2)previewVideo()});
stationStill.src='media/station.jpg';
redrawStill.src='media/station-redraw.jpg';
characterSheet.src='media/character-sheet.jpg';
