'use strict';
const $ = id => document.getElementById(id);
const stepButtons = [...document.querySelectorAll('[data-step]')];
const filters = [...document.querySelectorAll('[data-type]')];
const assets = {
  角色: {name: '旅人', description: '深色长外套，手持一封信。'},
  场景: {name: '郊外车站', description: '清晨的空站台，远山与低角度晨光。'},
  道具: {name: '未拆封的信', description: '奶白色信封，封口留有红色火漆。'}
};
const sample = {
  summary: '天亮前，一位旅人带着未拆封的信，来到郊外车站等车。',
  shots: [
    {start: 0, end: 3, action: '远景建立山间站台。旅人从左侧走入。'},
    {start: 3, end: 6, action: '镜头推近。旅人停下，握住信封，望向轨道。'}
  ],
  characters: [assets.角色],
  scenes: [assets.场景],
  objects: [assets.道具],
  audio_cues: [{start: 4.5, end: 6, speaker: '旅人', text: '我赶上了。'}]
};
const state = {step: 0, unlocked: 0, type: '角色', art: false, video: false, promptCustomized: false};
let textService = null, parsedSample = sample;
const delay = () => new Promise(resolve => setTimeout(resolve, 450));
const viewNames = ['source', 'assets', 'editor'];
const dimensions = {'16:9': [640, 360], '9:16': [360, 640], '1:1': [480, 480]};
const palettes = {
  source: ['#293c57', '#e6ad84', '#fff0c4', '#41556a', '#182838', '#aa8463'],
  warm: ['#352c43', '#f6ad68', '#fff1b3', '#754647', '#322637', '#d38e58'],
  cool: ['#142132', '#63899c', '#c4edf0', '#36586b', '#111f2c', '#537481']
};
let sourceAnimation = 0, compareAnimation = 0;

function showStep(step) {
  if (step < 0 || step > state.unlocked) return;
  state.step = step;
  viewNames.forEach((name, i) => { $(name).hidden = i !== step; });
  stepButtons.forEach((button, i) => {
    button.disabled = i > state.unlocked;
    if (i === step) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  $('back').hidden = step === 0;
  $('next').hidden = step === 2;
  $('next').disabled = state.unlocked <= step;
  if (step === 1) showAsset();
  if (step === 2) {
    updatePrompt();
    drawScene($('originalFrame'), 'source');
  }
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
function traveler(ctx, x, y, scale, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ellipse(ctx, 0, 2, 37, 7, '#1b1a27');
  polygon(ctx, [[-16,-50],[17,-50],[17,0],[6,0],[0,-31],[-5,0],[-18,0]], '#282538');
  polygon(ctx, [[-14,-91],[15,-90],[25,-33],[-24,-34]], color);
  ellipse(ctx, 0, -105, 13, 16, '#c18e79');
  ellipse(ctx, -2, -114, 13, 9, '#362531');
  polygon(ctx, [[13,-85],[29,-66],[34,-70],[25,-90]], color);
  envelope(ctx, 25, -80, 19);
  ctx.restore();
}
function drawScene(canvas, look, time = 0, withTraveler = true) {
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
  const card = assets[state.type];
  $('assetName').textContent = card.name;
  $('assetDescription').textContent = card.description;
  const canvas = $('assetFrame');
  canvas.hidden = !state.art;
  canvas.setAttribute('aria-label', card.name + '演示主图');
  filters.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.type === state.type)));
  if (!state.art) return;
  setSize(canvas, $('imageRatio').value);
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  if (state.type === '场景') {
    drawScene(canvas, $('style').value, 0, false);
    return;
  }
  ctx.fillStyle = '#e9dfd3';
  ctx.fillRect(0, 0, w, h);
  if (state.type === '道具') {
    const width = Math.min(w,h) * .53;
    envelope(ctx, (w - width)/2, h * .35, width);
    return;
  }
  const s = Math.min(w / 290, h / 170);
  [0.22, 0.5, 0.78].forEach((column, i) => {
    traveler(ctx, w * column, h * .78, s, ['#5b3940', '#45343b', '#51373c'][i]);
  });
}
function updatePrompt() {
  if (state.promptCustomized) return;
  const cue = parsedSample.audio_cues[0];
  const line = $('language').value === 'en' ? (cue.english || 'I made it.') : cue.text;
  const style = $('style').selectedOptions[0].textContent;
  $('prompt').value = [
    '场景：@郊外车站 · 清晨',
    '风格：' + style + ' · 画面比例 ' + $('videoRatio').value,
    ...parsedSample.shots.map((shot, index) =>
      '镜头' + (index + 1) + '（' + shot.start + '–' + shot.end + ' 秒）：' + shot.action),
    '对白：@旅人 · ' + line
  ].join('\n');
}
function setTextService(service) {
  textService = service;
  $('textKey').value = '';
  $('clearText').hidden = !service;
  $('textStatus').textContent = service ? '配置已应用 · ' + service.endpoint.hostname : '未配置，使用演示解析。';
  $('parse').textContent = service ? '调用文本解析（计费）' : '解析原片';
  $('parse').disabled = false;
  $('parseStatus').textContent = service ? '已配置文本服务，可调用接口整理样例。' : '可点击「解析原片」查看预置结果。';
}
async function analyzeSample({endpoint, model, key}) {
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
  canvas.hidden = !state.video;
  $('waitingVideo').hidden = state.video;
  $('playCompare').disabled = !state.video;
  if (!state.video) return;
  setSize(canvas, $('videoRatio').value);
  drawScene(canvas, $('style').value);
}

$('json').textContent = JSON.stringify(sample, null, 2);
$('redrawFrame').hidden = true;
drawScene($('sourceFrame'), 'source');
stepButtons.forEach(button => button.addEventListener('click', () => showStep(Number(button.dataset.step))));
filters.forEach(button => button.addEventListener('click', () => { state.type = button.dataset.type; showAsset(); }));
$('next').onclick = () => showStep(state.step + 1);
$('back').onclick = () => showStep(state.step - 1);
$('textSettings').onsubmit = event => {
  event.preventDefault();
  const key = $('textKey').value.trim();
  try {
    const endpoint = new URL($('textBase').value.trim());
    const model = $('textModel').value.trim();
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw Error('无效的 API 基础地址');
    }
    if (!model || !key) throw Error('配置不完整');
    endpoint.pathname = endpoint.pathname.replace(/\/+$/, '');
    if (!endpoint.pathname.endsWith('/chat/completions')) endpoint.pathname += '/chat/completions';
    setTextService({endpoint, model, key});
  } catch {
    $('textStatus').textContent = '请填写纯 HTTPS 接口地址、已开通的模型编码和密钥。';
  }
};
$('clearText').onclick = () => setTextService(null);
$('parse').onclick = async () => {
  const service = textService;
  $('parse').disabled = true;
  $('parseStatus').textContent = service ? '正在请求文本服务…' : '正在载入演示解析…';
  try {
    if (!service) await delay();
    const result = service ? await analyzeSample(service) : sample;
    if (service !== textService) return;
    parsedSample = result;
    $('json').textContent = JSON.stringify(result, null, 2);
    state.unlocked = Math.max(1, state.unlocked);
    $('jsonDetails').hidden = false;
    $('parseStatus').textContent = (service ? '文本解析完成' : '演示解析完成') + ' · 2 个镜头 · 1 个角色 · 1 个场景 · 1 个道具';
    showStep(state.step);
  } catch (error) {
    if (service === textService) $('parseStatus').textContent = error.message;
  } finally {
    if (service === textService) $('parse').disabled = false;
  }
};
$('generateAssets').onclick = async () => {
  $('generateAssets').disabled = true;
  $('assetStatus').textContent = '正在准备演示主图…';
  await delay();
  state.art = true;
  state.unlocked = 2;
  showAsset();
  $('assetStatus').textContent = '3 张演示主图已就绪';
  $('generateAssets').disabled = false;
  showStep(state.step);
};
$('generateVideo').onclick = async () => {
  if (!$('prompt').value.trim()) {
    $('videoStatus').textContent = '请先填写视频提示词。';
    return;
  }
  $('generateVideo').disabled = true;
  $('videoStatus').textContent = '正在准备演示新片…';
  await delay();
  state.video = true;
  previewVideo();
  $('videoStatus').textContent = '演示新片已就绪。点击「同步播放」对比。';
  $('generateVideo').disabled = false;
};
$('playSource').onclick = () => {
  if (sourceAnimation) return;
  sourceAnimation = 1;
  $('playSource').disabled = true;
  animate(time => drawScene($('sourceFrame'), 'source', time), () => {
    sourceAnimation = 0;
    $('playSource').disabled = false;
  });
};
$('playCompare').onclick = () => {
  if (compareAnimation) return;
  compareAnimation = 1;
  $('playCompare').disabled = true;
  animate(time => {
    drawScene($('originalFrame'), 'source', time);
    drawScene($('redrawFrame'), $('style').value, time);
  }, () => {
    compareAnimation = 0;
    $('playCompare').disabled = false;
  });
};
$('prompt').oninput = () => { state.promptCustomized = true; };
for (const id of ['language','style','imageRatio','videoRatio']) {
  $(id).onchange = () => { updatePrompt(); showAsset(); previewVideo(); };
}
