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
  const line = $('language').value === 'en' ? 'I made it.' : '我赶上了。';
  const style = $('style').selectedOptions[0].textContent;
  $('prompt').value = [
    '场景：@郊外车站 · 清晨',
    '风格：' + style + ' · 画面比例 ' + $('videoRatio').value,
    '镜头1（0–3 秒）：远景。@旅人从左侧走入站台，手握@未拆封的信。',
    '镜头2（3–6 秒）：缓慢推近。@旅人停下，望向轨道。',
    '对白：@旅人 · ' + line
  ].join('\n');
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
$('parse').onclick = async () => {
  $('parse').disabled = true;
  $('parseStatus').textContent = '正在载入演示解析…';
  await delay();
  state.unlocked = Math.max(1, state.unlocked);
  $('jsonDetails').hidden = false;
  $('parseStatus').textContent = '演示解析完成 · 2 个镜头 · 1 个角色 · 1 个场景 · 1 个道具';
  $('parse').textContent = '已完成解析';
  showStep(state.step);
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
