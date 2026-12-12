'use strict';
const $ = id => document.getElementById(id);
const stepButtons = [...document.querySelectorAll('[data-step]')];
const filters = [...document.querySelectorAll('[data-type]')];
const episodes = [];
function makeEpisode(source, file, url, duration){
  const clips=[];
  for(let start=0;start<duration;start+=15){
    clips.push({start,end:Math.min(start+15,duration),video:false,prompt:null,videoJob:false});
  }
  return {source,file,url,duration,clips,clipIndex:0,analysis:null,unlocked:0,parsing:false,assetJob:false};
}
const assetKeys={'角色':'characters','场景':'scenes','道具':'objects'};
const selectedClip=ep=>ep.clips[ep.clipIndex];
function safeHtml(value){
  return value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
}
function taskButton(button,label,detail=''){
  button.textContent=label;
  button.title=detail;
  button.setAttribute('aria-busy',String(Boolean(detail)));
}
function parseFeedback(ep){
  if(ep===currentEpisode()){
    taskButton($('parse'),ep.parsing?'正在解析':textService?'调用文本解析（计费）':'解析原片 · 生成 JSON',ep.parsing?ep.parseStage:'');
    if(ep.parsing)$('parseStatus').textContent=ep.parseStage;
  }
  syncEpisodeList();
}
function syncEpisodeList(){
  $('episodeList').replaceChildren(...episodes.map((episode,index)=>{
    const row=document.createElement('div');
    row.className='episode-row';
    const button=document.createElement('button');
    button.type='button';
    button.textContent='第 '+(index+1)+' 集';
    const video=episode.clips.find(clip=>clip.videoJob||clip.videoTask);
    const detail=(episode.parsing&&episode.parseStage)||(episode.assetJob&&(episode.assetProgress||'正在生成图片'))||(video&&(video.videoMessage||'视频任务处理中'));
    button.title=detail||episode.source.title;
    button.classList.toggle('episode-working',Boolean(detail));
    if(detail)button.setAttribute('aria-label',button.textContent+' · '+detail);
    button.classList.toggle('selected',index===state.episode);
    button.setAttribute('aria-pressed',String(index===state.episode));
    button.onclick=()=>showEpisode(index);
    const remove=document.createElement('button');
    remove.type='button';
    remove.className='episode-remove';
    remove.textContent='×';
    remove.title='删除第 '+(index+1)+' 集';
    remove.setAttribute('aria-label',remove.title);
    remove.onclick=()=>confirmEpisodeRemoval(episode);
    row.append(button,remove);
    return row;
  }));
}
function confirmEpisodeRemoval(episode){
  const index=episodes.indexOf(episode);
  if(index<0)return;
  const busy=()=>episode.parsing||episode.assetJob||episode.clips.some(clip=>clip.videoJob);
  if(busy()){
    openDemoDialog('删除剧集','<p>本集正在处理，请等当前操作结束后再删除。</p>');
    return;
  }
  const pending=episode.clips.some(clip=>clip.videoTask)||
    episodeAssets(episode.analysis||episode.source).some(asset=>pendingPictures.has(asset.id));
  openDemoDialog('删除第 '+(index+1)+' 集','<p>移除本集原片和本集保存的解析、资产及片段资料？</p>'+
    (pending?'<p class="note">已提交至供应商的任务将继续运行，仍可在供应商后台查询。</p>':'')+
    '<button type="button" class="danger" id="deleteEpisodeConfirm">确认删除本集</button>');
  $('deleteEpisodeConfirm').onclick=()=>{
    const position=episodes.indexOf(episode);
    if(position<0||busy())return;
    const active=currentEpisode(),{step,type}=state;
    episodes.splice(position,1);
    for(const asset of episodeAssets(episode.analysis||episode.source)){
      generatedPictures.delete(asset.id);
      pendingPictures.delete(asset.id);
    }
    URL.revokeObjectURL(episode.url);
    $('demoDialog').close();
    if(active===episode){
      showEpisode(Math.max(0,Math.min(position,episodes.length-1)));
    }else{
      state.episode=episodes.indexOf(active);
      state.type=type;
      syncEpisodeList();
      showStep(step);
    }
  };
}
const state = {step:0, episode:0, type:'角色'};
const generatedPictures = new Map();
const pendingPictures = new Map();
const assetLibrary=new Map();
function identityKeys(asset){
  return [asset.name,asset.englishName,...(Array.isArray(asset.aliases)?asset.aliases:[])].filter(Boolean)
    .map(name=>name.normalize('NFKC').trim().toLowerCase());
}
// Only collapse bare book titles and their generic physical-book suffixes.
function bookTitleKey(asset,type){
  if(type!=='道具'||asset.standalone)return '';
  const name=(asset.name||'').normalize('NFKC').trim();
  return name.match(/^《([^《》]+)》\s*(?:实体书|书籍|图书|纸质书)?$/u)?.[1].trim()||'';
}
function libraryGroups(type){
  const books=new Map(),groups=[];
  for(const row of assetLibrary.values()){
    if(row.type!==type)continue;
    const key=bookTitleKey(row,type);
    if(key&&books.has(key)){books.get(key).push(row);continue;}
    const group=[row];
    groups.push(group);
    if(key)books.set(key,group);
  }
  return groups;
}
function reusableAsset(asset,type){
  const entries=[...assetLibrary.values()].filter(row=>row.type===type&&row.url&&!row.standalone);
  const explicit=entries.find(row=>row.id===asset.libraryId);
  if(explicit)return explicit;
  const title=bookTitleKey(asset,type);
  if(title){
    const book=entries.find(row=>bookTitleKey(row,type)===title);
    if(book)return book;
  }
  const keys=identityKeys(asset);
  const generic=/^(?:我|他|她|你|爸|妈|青年|男子|女子|少年|女孩|男孩|young man|man|woman|girl|boy|房间|室内|卧室)$/i;
  const matches=entries.filter(row=>identityKeys(row).some(name=>keys.includes(name)&&(!generic.test(name)||asset.description===row.description)));
  return matches.length===1?matches[0]:null;
}
function useLibraryImage(asset,row){
  asset.libraryId=row.id;
  if(row.englishName)asset.englishName=row.englishName;
  generatedPictures.set(asset.id,row.url);
}
function syncLibraryImages(){
  for(const ep of episodes){
    if(!ep.analysis)continue;
    for(const [type,group] of Object.entries(assetKeys)){
      for(const asset of ep.analysis[group]){
        if(pictureReady(asset)||pendingPictures.has(asset.id))continue;
        const row=reusableAsset(asset,type);
        if(row)useLibraryImage(asset,row);
      }
    }
    if(episodeAssets(ep.analysis).every(pictureReady))ep.unlocked=2;
  }
}
function assetVersions(row){
  if(!row.history)row.history=[];
  if(row.url&&!row.history.some(version=>version.url===row.url))row.history.push({url:row.url});
  return row.history;
}
function recordAssetImage(row,url,task){
  const versions=assetVersions(row);
  versions.push({url,prompt:task?.prompt||'',refs:task?.refs||[],created:Date.now()});
  row.url=url;
}
function storeAssetImage(asset,type,url,task){
  const previous=assetLibrary.get(asset.libraryId)||(bookTitleKey(asset,type)&&reusableAsset(asset,type));
  const row=previous?.type===type?previous:{...asset,type};
  recordAssetImage(row,url,task);
  assetLibrary.set(row.id,row);
  useLibraryImage(asset,row);
  for(const ep of episodes){
    for(const other of ep.analysis?.[assetKeys[type]]||[]){
      if(other.libraryId===row.id)useLibraryImage(other,row);
    }
  }
  syncLibraryImages();
}
function showAssetLibrary(type){
  openDemoDialog(type+'资产库','<div class="library-toolbar"><input type="search" aria-label="搜索资产" placeholder="搜索名称、别名或描述"><button type="button">＋ 新建'+type+'</button></div><div id="libraryRows"></div>');
  const toolbar=$('demoModal').querySelector('.library-toolbar');
  const search=toolbar.querySelector('input');
  toolbar.querySelector('button').onclick=()=>editLibraryAsset({id:crypto.randomUUID(),type,name:'',description:'',standalone:true});
  const render=()=>{
    const list=$('libraryRows');
    list.replaceChildren();
    const term=search.value.trim().toLowerCase();
    for(const versions of libraryGroups(type)){
      if(!versions.some(item=>[...identityKeys(item),item.description||''].join(' ').toLowerCase().includes(term)))continue;
      const row=versions.find(item=>item.url)||versions[0];
      const button=document.createElement('button');
      button.className='library-card';
      const preview=document.createElement('span');
      preview.className='library-preview';
      preview.textContent='待生成主图';
      if(row.url){
        const image=new Image();image.alt=assetTitle(row);image.src=row.url;
        preview.replaceChildren(image);
      }
      const title=document.createElement('strong');title.textContent=assetTitle(row);
      const description=document.createElement('small');description.textContent=row.description;
      button.append(preview,title,description);
      if(row.feedback){const note=document.createElement('small');note.textContent=row.feedback;button.append(note);}
      button.onclick=()=>editLibraryAsset(row);
      list.append(button);
    }
    if(!list.childElementCount)list.textContent=term?'没有匹配的资产':'暂无'+type+'资产';
  };
  search.oninput=render;
  render();
}
function editLibraryAsset(row){
  openDemoDialog(row.type+'资产详情','<button type="button" id="libBack">‹ 返回资产库</button><form id="libForm" class="stack"><label>名称<input name="name" required></label><label>资产描述<textarea name="description" required></textarea></label><label>图片提示词<textarea name="imagePrompt" rows="7" placeholder="默认按资产描述和作品风格生成"></textarea></label><div id="imageHistory"></div><button value="save">保存</button><button value="generate">生成主图</button><p role="status"></p></form>');
  $('libBack').onclick=()=>showAssetLibrary(row.type);
  const form=$('libForm');
  form.querySelector('[role=status]').textContent=row.feedback||'';
  form.elements.namedItem('name').value=row.name;
  form.elements.description.value=row.description;
  if(row.url){
    const image=document.createElement('img');
    image.className='asset-image-preview';image.src=row.url;form.prepend(image);
  }
  const versions=assetVersions(row);
  const pending=row.task&&!row.task.terminal?row.task:null;
  const defaultPrompt=()=>assetImagePrompt({...row,name:form.elements.namedItem('name').value,description:form.elements.description.value},row.type,$('style').selectedOptions[0].textContent,$('imageRatio').value);
  const promptField=form.elements.imagePrompt;
  let custom=Boolean(row.imagePrompt||pending);
  promptField.value=pending?.prompt||row.imagePrompt||(row.name?defaultPrompt():'');
  promptField.oninput=()=>{custom=Boolean(promptField.value.trim());};
  form.oninput=event=>{if(!custom&&['name','description'].includes(event.target.name))promptField.value=defaultPrompt();};
  const selectedRefs=new Set(pending?.refs??row.selectedRefs??(row.url?[row.url]:[]));
  const history=$('imageHistory');
  if(versions.length){
    const heading=document.createElement('h3');heading.textContent='历史图片 · 勾选作为生成参考';history.append(heading);
    const grid=document.createElement('div');grid.className='image-history-grid';history.append(grid);
    for(const [i,version] of versions.entries()){
      const card=document.createElement('div');
      const label=document.createElement('label'),check=document.createElement('input'),image=new Image();
      check.type='checkbox';check.checked=selectedRefs.has(version.url);check.disabled=Boolean(pending);
      check.onchange=()=>{if(check.checked)selectedRefs.add(version.url);else selectedRefs.delete(version.url);};
      image.src=version.url;image.alt='版本 '+(i+1);
      label.append(image,check,'版本 '+(i+1)+(version.url===row.url?' · 当前主图':''));
      card.append(label);
      if(version.prompt){
        const details=document.createElement('details'),summary=document.createElement('summary'),text=document.createElement('p');
        summary.textContent='生成提示词';text.textContent=version.prompt;details.append(summary,text);card.append(details);
      }
      grid.append(card);
    }
  }
  const generate=form.querySelector('[value=generate]');
  generate.textContent=pending?'继续原任务':row.url?'重新生成主图':'生成主图';
  promptField.readOnly=Boolean(pending);
  const titleKey=bookTitleKey(row,row.type);
  if(titleKey){
    const versions=[...assetLibrary.values()].filter(item=>bookTitleKey(item,row.type)===titleKey);
    if(versions.length>1){
      const label=document.createElement('label');
      label.textContent='已有版本';
      const select=document.createElement('select');
      for(const [index,item] of versions.entries())select.add(new Option((index+1)+' · '+item.name,item.id,false,item.id===row.id));
      select.onchange=()=>editLibraryAsset(assetLibrary.get(select.value));
      label.append(select);
      form.prepend(label);
    }
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    const status=form.querySelector('[role=status]');
    if(assetBatchRunning){status.textContent='请等待当前图片任务完成。';return;}
    row.name=form.elements.namedItem('name').value.trim();
    row.description=form.elements.description.value.trim();
    if(!row.name||!row.description)return;
    row.imagePrompt=custom?promptField.value.trim():'';
    row.selectedRefs=[...selectedRefs];
    assetLibrary.set(row.id,row);
    if(event.submitter?.value!=='generate'){await saveProject();showAssetLibrary(row.type);return;}
    saveProject();
    const service=mediaServices.image;
    if(!service){openModelSettings('image');return;}
    assetBatchRunning=true;
    try{
      const ratio=$('imageRatio').value;
      if(pending&&!sameService(pending.service,service))throw Error('请切回提交原任务的图片模型和线路，再继续查询。');
      if(service.star&&row.selectedRefs.some(url=>!mediaProviders.httpsMedia(url)))throw Error('星核参考图需要 HTTPS 地址，请取消本地图片或使用已上传的主图。');
      const task=pending||{
        order:crypto.randomUUID(),ratio,service:publicService(service),
        prompt:row.imagePrompt||defaultPrompt(),refs:[...selectedRefs]};
      row.task=task;
      await saveProject();
      taskButton(form.querySelector('[value=generate]'),'正在生成','正在请求图片服务');
      status.textContent=row.feedback='正在生成主图…';
      const resultUrl=await mediaProviders.image(service,task.prompt,task.ratio,task,saveProject,message=>{status.textContent=row.feedback=message;if($('libraryRows'))showAssetLibrary(row.type);});
      recordAssetImage(row,resultUrl,task);row.selectedRefs=[resultUrl];
      delete row.task;row.feedback='主图已就绪';
      for(const ep of episodes)for(const asset of ep.analysis?.[assetKeys[row.type]]||[]){
        if(asset.libraryId===row.id)useLibraryImage(asset,row);
      }
      syncLibraryImages();
      if(form.isConnected&&$('demoDialog').open)editLibraryAsset(row);
    }catch(error){
      if(row.task&&!row.task.id&&(!service.star||error.code==='IMAGE_RATIO'||(error.status>=400&&error.status<500&&error.status!==408&&error.status!==429)))delete row.task;
      status.textContent=row.feedback=error.message;
    }
    finally{
      assetBatchRunning=false;
      if($('libraryRows'))showAssetLibrary(row.type);
      else if(form.isConnected&&$('demoDialog').open)editLibraryAsset(row);
      await saveProject();
      if(state.step===1)showAsset();
    }
  };
}
let assetBatchRunning=false;
const mediaServices = {image:null, video:null};
const pictureReady = asset => generatedPictures.has(asset.id);
const currentEpisode = () => episodes[state.episode];
const episodeAssets = source => [...source.characters,...source.scenes,...source.objects];
const assetTitle = asset => asset.englishName||asset.name;
let textService = null;
const viewNames = ['source', 'assets', 'editor', 'film'];
const projectFields=['projectName','language','style','imageRatio','videoRatio'];
const modelDrafts={};
const restoreModelSettings={};
let storageReady=false;
let saveQueue=Promise.resolve();
let saveRevision=0;
let splitDraft=[],splitBusy=false,splitName='';
$('openSplit').onclick=()=>{renderSplit();$('splitDialog').showModal();};
$('splitNext').onclick=acceptSplit;
function renderSplit(){
  if(splitDraft.length&&!splitBusy&&!$('splitStatus').textContent)$('splitStatus').textContent='原片已切好，可进入下一步。';
  $('splitSummary').textContent=$('splitStatus').textContent;
  $('splitNext').hidden=splitBusy||!splitDraft.length;
  $('splitFile').disabled=splitBusy;
  $('splitRun').disabled=splitBusy||!$('splitFile').files.length;
  $('next').disabled=splitBusy||(!splitDraft.length&&!episodes.length);
}
$('splitFile').onchange=()=>{splitDraft=[];splitName='';$('splitStatus').textContent='';renderSplit();saveProject();};
$('splitRun').onclick=async()=>{
  if(splitBusy)return;
  const file=$('splitFile').files[0];if(!file)return;
  splitBusy=true;renderSplit();
  const url=URL.createObjectURL(file);
  try{
    $('splitStatus').textContent='正在读取原片并加载切分组件…';
    const duration=await readVideoDuration(url);
    if(!Number.isFinite(duration)||duration<=0)throw Error('未能读取有效的视频时长。');
    splitDraft=await splitVideoFile(file,duration,message=>{$('splitStatus').textContent=$('splitSummary').textContent=message;});
    splitName=file.name.replace(/\.[^.]+$/,'');
    $('splitStatus').textContent='原片已切好，可进入下一步。';
    await saveProject();
  }catch(error){$('splitStatus').textContent=error.message;}
  finally{URL.revokeObjectURL(url);splitBusy=false;if(state.step===-1)renderSplit();}
};
function acceptSplit(){
  if(splitBusy)return;
  if(!splitDraft.length){showStep(0);return;}
  const first=episodes.length;
  for(const part of splitDraft){
    const source={title:part.file.name.slice(0,-4),characters:[],scenes:[],objects:[],shots:[],audio_cues:[]};
    episodes.push(makeEpisode(source,part.file,URL.createObjectURL(part.file),part.end-part.start));
  }
  splitDraft=[];$('splitFile').value='';$('splitStatus').textContent='';
  if(!$('projectName').value.trim())$('projectName').value=splitName;
  splitName='';$('projectName').oninput();showEpisode(first);
}

function publicService(service){
  return service && {endpoint:String(service.endpoint),model:service.model,route:service.route};
}
function sameService(first,second){
  return first&&second&&String(first.endpoint)===String(second.endpoint)&&first.model===second.model&&
    (first.route||'')===(second.route||'');
}

function saveProject(){
  if(!storageReady)return Promise.resolve();
  const revision=++saveRevision;
  $('saveState').textContent='正在保存…';
  const assets=new Set(episodes.flatMap(ep=>ep.analysis?episodeAssets(ep.analysis).map(asset=>asset.id):[]));
  const saved={
    splitDraft,splitName,
    fields:Object.fromEntries(projectFields.map(id=>[id,$(id).value])),
    state:{...state},
    modelDrafts:{...modelDrafts},
    library:[...assetLibrary.values()],
    episodes:episodes.map(({source,file,duration,analysis,unlocked,clipIndex,clips})=>({
      source,file,duration,analysis,unlocked,clipIndex,
      clips:clips.map(({start,end,prompt,videoUrl,video,videoMessage,videoTask,referenceVideoUrl,linkedFrom,referenceIds,tailFrameUrl,completedTask,videoVersions,adoptedVersion})=>({
        start,end,prompt,videoUrl,video,videoMessage,referenceVideoUrl,linkedFrom,referenceIds,tailFrameUrl,completedTask,videoVersions,adoptedVersion,
        videoTask:videoTask&&{id:videoTask.id,linkedFrom:videoTask.linkedFrom,service:publicService(videoTask.service)}
      }))
    })),
    images:[...generatedPictures].filter(([id])=>assets.has(id)),
    pendingImages:[...pendingPictures].filter(([id,task])=>assets.has(id)&&task.service.star).map(([id,task])=>[
      id,{...task,service:{...publicService(task.service),star:true}}
    ])
  };
  saveQueue=saveQueue.then(async()=>{
    if(revision!==saveRevision)return;
    await projectStore.save(saved);
    if(revision===saveRevision)$('saveState').textContent='已保存到此浏览器';
  }).catch(()=>{
    if(revision===saveRevision)$('saveState').textContent='保存失败，请检查浏览器存储空间';
  });
  return saveQueue;
}

async function restoreProject(){
  document.body.inert=true;
  $('saveState').textContent='正在读取本地工程…';
  try{
    const saved=await projectStore.load();
    if(!saved){
      showEpisode(0);showStep(-1);
      storageReady=true;
      $('saveState').textContent='更改会自动保存到此浏览器';
      return;
    }
    splitDraft=saved.splitDraft||[];splitName=saved.splitName||'';
    for(const id of projectFields)if(saved.fields?.[id]!=null)$(id).value=saved.fields[id];
    for(const [kind,draft] of Object.entries(saved.modelDrafts||{})){
      if(Object.hasOwn(restoreModelSettings,kind))restoreModelSettings[kind](draft);
    }
    for(const [id,url] of saved.images||[])generatedPictures.set(id,url);
    for(const [id,task] of saved.pendingImages||[])pendingPictures.set(id,task);
    for(const ep of saved.episodes||[]){
      episodes.push({...ep,url:URL.createObjectURL(ep.file),parsing:false,assetJob:false});
    }
    for(const row of saved.library||[])assetLibrary.set(row.id,row);
    for(const ep of episodes){
      for(const [type,group] of Object.entries(assetKeys)){
        for(const asset of ep.analysis?.[group]||[]){
          if(!pictureReady(asset)||assetLibrary.has(asset.libraryId))continue;
          asset.libraryId=asset.id;
          assetLibrary.set(asset.id,{...asset,type,url:generatedPictures.get(asset.id)});
        }
      }
    }
    syncLibraryImages();
    $('projectName').oninput();
    showEpisode(Math.min(saved.state?.episode||0,Math.max(episodes.length-1,0)));
    if(Object.hasOwn(assetKeys,saved.state?.type))state.type=saved.state.type;
    showStep(episodes.length?(saved.state?.step===3?3:Math.min(saved.state?.step||0,currentEpisode()?.unlocked||0)):-1);
    storageReady=true;
    $('saveState').textContent='已从此浏览器恢复工程';
  }catch{
    $('saveState').textContent='无法读取本地工程，本次更改不会自动保存';
  }finally{
    document.body.inert=false;
  }
}

let exportingFilm=false, filmSignature='',filmUrl='';
function filmParts(){
  let previous=null;
  return episodes.flatMap((ep,i)=>ep.clips.map((clip,j)=>{
    const label='第 '+(i+1)+' 集 · 片段 '+(j+1);
    const url=clip.videoUrl||'';
    const ready=Boolean(url);
    const predecessorChanged=Boolean(url&&previous&&clip.linkedFrom&&clip.linkedFrom!==previous.url);
    const part={label,url,ready,predecessorChanged,clip};
    previous=part;
    return part;
  }));
}
function renderFilm(){
  const parts=filmParts();
  const signature=JSON.stringify(parts.map(({url,ready})=>[url,ready]));
  if(filmSignature!==signature){
    filmSignature=signature;
    if(filmUrl)URL.revokeObjectURL(filmUrl);
    filmUrl='';
    $('filmDownload').hidden=true;
    $('filmStatus').textContent='';
  }
  $('filmParts').replaceChildren(...parts.map(part=>{
    const row=document.createElement('li');
    row.textContent=part.label+' · '+(part.ready?(part.predecessorChanged?'已有成片（上一段已切换版本）':'已就绪'):'等待生成转绘视频');
    return row;
  }));
  $('exportFilm').disabled=exportingFilm||!parts.length||parts.some(part=>!part.ready);
}
$('exportFilm').onclick=async()=>{
  if(exportingFilm)return;
  const parts=filmParts();
  if(!parts.length||parts.some(part=>!part.ready))return;
  exportingFilm=true;
  renderFilm();
  $('filmStatus').textContent='正在准备导出…';
  try{
    const blob=await assembleFilm(parts.map(({url,label})=>({url,label})),msg=>{$('filmStatus').textContent=msg;});
    if(JSON.stringify(parts.map(({url,ready})=>[url,ready]))!==JSON.stringify(filmParts().map(({url,ready})=>[url,ready])))throw Error('剧集已变动，请重新导出。');
    if(filmUrl)URL.revokeObjectURL(filmUrl);
    filmUrl=URL.createObjectURL(blob);
    const link=$('filmDownload');
    link.href=filmUrl;
    link.download=($('projectName').value.trim()||'转绘成片')+'.mp4';
    link.hidden=false;
    link.click();
    $('filmStatus').textContent='成片已就绪，可再次下载。';
  }catch(error){$('filmStatus').textContent=error.message;}
  finally{exportingFilm=false;renderFilm();}
};
function showStep(step) {
  const ep = currentEpisode();
  if (step < -1 || (step===3?!episodes.length:step > (ep?.unlocked??0))) return;
  if(step!==0)$('sourceUpload').pause();
  if(step!==2){$('originalUpload').pause();$('generatedVideo').pause();}
  if(step!==-1&&$('splitDialog').open)$('splitDialog').close();
  $('splitStage').hidden=step!==-1;
  state.step = step;
  viewNames.forEach((name, i) => { $(name).hidden = i !== step; });
  stepButtons.forEach(button => {
    const i=Number(button.dataset.step);
    button.disabled = i===3?!episodes.length:i > (ep?.unlocked??0);
    button.classList.toggle('current',i===step);
    if (i === step) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  $('back').hidden = step === -1;
  $('next').hidden = step === 3;
  $('next').disabled = !ep||(step!==2&&ep.unlocked <= step);
  $('next').textContent=step===1?'下一步 · 准备对白':'下一步';
  $('worksSettings').hidden=step!==0;
  $('clipSettings').hidden=step!==2;
  $('clipListTitle').hidden=$('clipListItem').hidden=step!==2;
  if(step===3)renderFilm();
  if(step===-1)renderSplit();
  if (step === 1) showAsset();
  if (step === 2) {
    const clip=selectedClip(ep);
    $('clipListItem').replaceChildren(...ep.clips.map(({start,end},index)=>new Option('片段 '+(index+1)+' · '+start+'–'+end.toFixed(1)+' 秒',index)));
    $('clipListItem').value=ep.clipIndex;
    $('clipHeading').textContent='片段 '+(ep.clipIndex+1);
    $('clipCaption').textContent=ep.source.title+' · '+clip.start+'–'+clip.end.toFixed(1)+' 秒';
    const original=$('originalUpload');
    original.pause();
    if(original.getAttribute('src')!==ep.url) original.src=ep.url;
    original.currentTime=clip.start;
    updatePrompt();
    renderVideoReferences();
    previewVideo();
  }
  saveProject();
}
function showEpisode(index) {
  state.episode = index;
  state.type = '角色';
  const ep=currentEpisode();
  syncEpisodeList();
  $('emptyProject').hidden=Boolean(ep);
  document.querySelector('#source > .parse-panel').hidden=!ep;
  document.querySelector('.demo-source-frame').hidden=!ep;
  if(!ep){
    const player=$('sourceUpload');
    player.pause();
    player.removeAttribute('src');
    player.load();
    $('episodeCaption').textContent='';
    $('json').textContent='';
    $('json').hidden=true;
    $('jsonToggle').disabled=$('downloadAnalysis').disabled=true;
    showStep(0);
    return;
  }
  const clip=selectedClip(ep);
  $('parse').disabled=ep.parsing;
  $('generateAssets').disabled=ep.assetJob;
  $('generateVideo').disabled=clip.videoJob;
  $('videoStatus').textContent=clip.videoMessage||'';
  const player=$('sourceUpload');
  player.pause();
  if(player.getAttribute('src')!==ep.url)player.src=ep.url;
  $('json').hidden=true;
  $('jsonToggle').disabled=$('downloadAnalysis').disabled=!ep.analysis;
  $('parseBadge').textContent=ep.parsing?'正在解析':ep.parseError?'解析失败':ep.analysis?'✓ 已生成 JSON 资产':'等待解析';
  $('json').textContent=ep.analysis?JSON.stringify(ep.analysis,null,2):'';
  $('parseStatus').textContent=ep.parsing?'正在解析…':ep.parseError|| (ep.analysis?'已生成本集解析 JSON。':
    '已载入《'+ep.source.title+'》。'+(!textService?'请配置支持视频和音频输入的文本模型。':'点击「解析原片」查看镜头与资产。'));
  $('episodeCaption').textContent='第 '+(index+1)+' 集 · '+ep.source.title+' · '+ep.duration.toFixed(1)+' 秒';
  parseFeedback(ep);
  showStep(0);
}
function showAsset() {
  const ep=currentEpisode();
  if(!ep)return;
  const groups=ep.analysis||ep.source;
  const cards=groups[assetKeys[state.type]];
  const all=episodeAssets(groups);
  const ready=all.filter(pictureReady).length;
  $('generateAssets').disabled=assetBatchRunning||ready===all.length;
  taskButton($('generateAssets'),ep.assetJob?'正在生成图片':'批量生成本集图片',ep.assetJob?(ep.assetProgress||'准备生成'):'');
  const add=$('demoAddAsset');
  add.textContent='＋ 新增'+state.type;
  filters.forEach(button=>{
    const selected=button.dataset.type===state.type;
    button.textContent=button.dataset.type+' · '+groups[assetKeys[button.dataset.type]].length;
    button.classList.toggle('selected',selected);
    button.setAttribute('aria-pressed',String(selected));
  });
  const rendered=cards.map(asset=>renderAssetCard(ep,asset,state.type));
  $('demoAssets').replaceChildren(...rendered,add);
  $('assetStatus').textContent=ep.assetError||(ep.assetJob?(ep.assetProgress||'正在生成本集主图…'):
    !cards.length?'本集暂无'+state.type:'本集主图已生成 '+ready+' / '+all.length+' 张。');
}
function renderAssetCard(ep,asset,type){
  const card=$('assetCardTemplate').content.firstElementChild.cloneNode(true);
  const character=type==='角色';
  card.classList.toggle('character-card',character);
  const original=card.querySelector('.original-character');
  original.hidden=!character;
  if(character)loadAssetReference(ep,asset,original);
  const thumb=card.querySelector('.asset-thumb');
  const image=thumb.querySelector('img');
  const placeholder=thumb.querySelector('.asset-image-status');
  const url=generatedPictures.get(asset.id);
  const details=card.querySelector('.asset-edit');
  details.querySelector('strong').textContent=assetTitle(asset);
  const zoom=card.querySelector('[data-card-action="zoom"]');
  const options=card.querySelector('[data-card-action="options"]');
  const remove=card.querySelector('[data-card-action="delete"]');
  const open=()=>openAssetOptions(ep,asset);
  details.onclick=thumb.onclick=options.onclick=open;
  zoom.onclick=()=>openAssetImage(assetTitle(asset),url);
  const generate=card.querySelector('[data-card-action="generate"]');
  const active=ep.assetJob&&ep.activeAsset===asset.id;
  const pending=pendingPictures.get(asset.id);
  taskButton(generate,active?'生成中':'生图',active?ep.assetProgress:'');
  if(active||pending?.feedback||pictureReady(asset)){
    const status=document.createElement('small');status.className='asset-task-status';
    status.textContent=active?ep.assetProgress:pending?.feedback||'主图已就绪';
    card.append(status);
  }
  generate.disabled=assetBatchRunning;
  generate.onclick=()=>generateAssetImages(asset);
  card.oncontextmenu=event=>{event.preventDefault();open();};
  remove.hidden=false;
  remove.title='删除'+type;
  remove.setAttribute('aria-label',remove.title);
  remove.disabled=ep.assetJob;
  remove.onclick=()=>confirmAssetRemoval(ep,asset,type);
  if(url){
    image.alt=assetTitle(asset)+'主图';
    image.onload=()=>{image.hidden=false;placeholder.hidden=true;zoom.hidden=false;};
    image.onerror=()=>{image.hidden=true;placeholder.hidden=false;placeholder.textContent='主图暂不可用';zoom.hidden=true;};
    image.src=url;
  }
  return card;
}

function openAssetImage(title,url){
  openDemoDialog(safeHtml(title),'<img class="asset-image-preview" id="assetImagePreview" alt="">');
  const image=$('assetImagePreview');
  image.alt=title;
  image.src=url;
}

function loadAssetReference(ep,asset,button){
  const time=asset.referenceTime;
  if(time==null)return;
  ep.referenceFrames??=new Map();
  if(!ep.referenceFrames.has(time))ep.referenceFrames.set(time,readReferenceFrame(ep,time));
  ep.referenceFrames.get(time).then(url=>{
    if(!url)return;
    const image=button.querySelector('img');
    image.src=url;
    image.hidden=false;
    button.querySelector('.source-frame-status').hidden=true;
    button.disabled=false;
    button.onclick=()=>openAssetImage(asset.name+' · 原片参考',url);
  });
}

function readReferenceFrame(ep,time){
  return new Promise(resolve=>{
    const video=document.createElement('video');
    const finish=url=>{
      clearTimeout(timeout);
      video.onloadeddata=video.onseeked=video.onerror=null;
      video.removeAttribute('src');
      video.load();
      resolve(url);
    };
    const capture=()=>{
      try{
        const canvas=document.createElement('canvas');
        canvas.width=Math.min(video.videoWidth,640);
        canvas.height=Math.round(video.videoHeight*canvas.width/video.videoWidth);
        canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
        finish(canvas.toDataURL('image/jpeg',.84));
      }catch{finish(null);}
    };
    const timeout=setTimeout(()=>finish(null),8000);
    video.muted=true;
    video.preload='auto';
    video.onloadeddata=()=>{
      if(time===0)capture();
      else video.currentTime=Math.min(time,ep.duration-.001);
    };
    video.onseeked=capture;
    video.onerror=()=>finish(null);
    video.src=ep.url;
  });
}

function openAssetOptions(ep,asset){
  openDemoDialog(safeHtml(assetTitle(asset)),'<form id="assetOptionsForm" class="stack">'+
    '<label class="field">资产描述<textarea name="description" required></textarea></label>'+
    '<label class="field">替换主图（HTTPS 地址）<input name="imageUrl" type="url"></label>'+
    '<button class="primary" type="submit">保存资产</button><p role="status"></p></form>');
  const form=$('assetOptionsForm');
  const type=Object.keys(assetKeys).find(key=>ep.analysis[assetKeys[key]].includes(asset));
  const select=document.createElement('select');
  select.setAttribute('aria-label','引用资产库主图');
  select.add(new Option('引用资产库主图',''));
  for(const row of assetLibrary.values())if(row.type===type&&row.url)select.add(new Option(assetTitle(row),row.id));
  form.prepend(select);
  select.onchange=()=>{if(select.value)form.elements.imageUrl.value=mediaProviders.httpsMedia(assetLibrary.get(select.value).url);};
  form.elements.description.value=asset.description;
  form.elements.imageUrl.value=mediaProviders.httpsMedia(generatedPictures.get(asset.id));
  form.onsubmit=event=>{
    event.preventDefault();
    const url=form.elements.imageUrl.value.trim();
    const description=form.elements.description.value.trim();
    if(!description)return;
    if(url&&!mediaProviders.httpsMedia(url)){
      form.querySelector('[role="status"]').textContent='请输入有效的 HTTPS 图片地址。';
      return;
    }
    if((url||select.value)&&(assetBatchRunning||ep.assetJob)){
      form.querySelector('[role="status"]').textContent='本集正在生成图片，完成后可替换主图。';
      return;
    }
    asset.description=description;
    const row=assetLibrary.get(select.value);
    if(row&&(!url||url===row.url)){
      useLibraryImage(asset,row);
      pendingPictures.delete(asset.id);
    }
    else if(url&&url!==generatedPictures.get(asset.id))storeAssetImage(asset,type,url);
    if(episodeAssets(ep.analysis).every(pictureReady))ep.unlocked=2;
    $('json').textContent=JSON.stringify(ep.analysis,null,2);
    $('demoDialog').close();
    showStep(1);
  };
}

function confirmAssetRemoval(ep,asset,type){
  openDemoDialog('删除'+type,'<p>从本集移除「'+safeHtml(assetTitle(asset))+'」及其主图引用？</p>'+
    '<button type="button" class="danger" id="removeAssetConfirm">确认删除</button>');
  $('removeAssetConfirm').onclick=()=>{
    if(ep.assetJob)return;
    ep.analysis[assetKeys[type]]=ep.analysis[assetKeys[type]].filter(item=>item!==asset);
    generatedPictures.delete(asset.id);
    pendingPictures.delete(asset.id);
    $('json').textContent=JSON.stringify(ep.analysis,null,2);
    if(episodeAssets(ep.analysis).every(pictureReady))ep.unlocked=2;
    $('demoDialog').close();
    showStep(1);
  };
}

function assetMentionPattern(names,explicit=false){
  const tokens=[...new Set(names.filter(name=>typeof name==='string'&&name.trim().length>=2))]
    .sort((a,b)=>b.length-a.length)
    .map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
  if(!tokens.length)return null;
  return new RegExp((explicit?'@':'@?')+'('+tokens.join('|')+')','gu');
}
function mapPromptMentions(prompt,pattern,replace){
  if(!pattern)return prompt;
  return prompt.split('\n').map(line=>{
    const dialogue=line.startsWith('对白：')?line.indexOf(' · '):line.indexOf('对白：');
    const end=dialogue>=0?dialogue:line.length;
    return line.slice(0,end).replace(pattern,replace)+line.slice(end);
  }).join('\n');
}
function canonicalCharacterMentions(prompt,characters){
  const aliases=new Map(),canonical=new Map();
  for(const asset of characters){
    const title=assetTitle(asset);
    if(asset.englishName)canonical.set(title,'@'+title);
    for(const name of [asset.name,...(asset.aliases||[])]){
      if(typeof name!=='string')continue;
      const mention=asset.englishName?'@'+title:name;
      if(aliases.has(name)&&aliases.get(name)!==mention)aliases.set(name,name);
      else aliases.set(name,mention);
    }
  }
  for(const [name,mention] of canonical)aliases.set(name,mention);
  return mapPromptMentions(prompt,assetMentionPattern([...aliases.keys()]),(_,name)=>aliases.get(name));
}
const promptStart='_::~OUTPUT_START::~_';
const promptField='_::~FIELD::~_';
const promptEnd='_::~OUTPUT_END::~_';
const cleanFrame='无任何文字，无字幕，无标题文字，无角色名字文字，无水印，无背景音乐，无配乐，纯净画面';
const audioDirection='混音：所有对白（含OS/VO）最低音量3（清晰），强调时用音量4。低语或虚弱用气息、语速和尾音表现，保持吐字清晰。环境音用音量1至3，始终低于对白。同一角色声线保持一致。';

function formatVideoPrompt(body,duration){
  if(body.trimStart().startsWith(promptStart)&&body.includes(promptField)&&body.trimEnd().endsWith(promptEnd)){
    return body.includes(audioDirection)?body:body.replace(promptField,promptField+'\n'+audioDirection);
  }
  return [promptStart,'无',promptField,audioDirection,body,cleanFrame,
    '以下为无效文字，请勿参考','⏱ 校验：总'+duration+'s ｜ 镜头数：'+(body.match(/^镜头\s*\d+/gm)||[]).length,promptEnd].join('\n');
}
function storyboardPrompt(analysis,clip,duration){
  const within=item=>item.start<clip.end&&item.end>clip.start;
  const shots=analysis.shots.filter(within);
  if(!shots.length)shots.push({start:clip.start,end:clip.end,action:'保留原片画面与动作。'});
  const cuesByShot=shots.map(()=>[]);
  const overlap=(a,b)=>Math.max(0,Math.min(a.end,b.end,clip.end)-Math.max(a.start,b.start,clip.start));
  for(const cue of analysis.audio_cues.filter(within)){
    const shot=shots.reduce((best,item,index)=>overlap(cue,item)>overlap(cue,shots[best])?index:best,0);
    cuesByShot[shot].push(cue);
  }
  const assetNames=items=>items.map(asset=>'@'+assetTitle(asset)).join('，')||'无';
  const scene=assetNames(analysis.scenes||[]);
  const english=$('language').value==='en';
  const headers=[
    '场景：'+scene,
    '时间段：按原片',
    '光线锚定：沿用原片光源方向与色温',
    '站位锚定：沿用原片起始站位及动作关系',
    '出场角色：'+assetNames(analysis.characters),
    '物品：'+assetNames(analysis.objects||[]),
    '风格：'+$('style').selectedOptions[0].textContent+' · 画面比例 '+$('videoRatio').value,
    '时长：'+duration+'s'
  ];
  const blocks=shots.map((shot,index)=>{
    const cues=cuesByShot[index];
    const dialogue=cues.flatMap(cue=>{
      const words=english?cue.english:cue.text;
      if(!words)return [];
      const seconds=Math.max(.1,Math.min(cue.end,clip.end)-Math.max(cue.start,clip.start));
      const count=english?words.trim().split(/\s+/u).length:(words.match(/[\p{L}\p{N}]/gu)||[]).length;
      const rate=Math.max(.1,Number((count/seconds).toFixed(1)))+(english?'词/秒':'字/秒');
      const role=cue.speaker||'原片说话人';
      return ['【配音指令：'+role+'｜沿用角色固定声线｜状态与语气：依原片，吐字清晰｜音量3（清晰）/语速'+rate+'。对白：'+words+'】'];
    });
    const sounds=[...new Set(cues.map(cue=>cue.sound).filter(Boolean))];
    const seconds=Number((Math.min(clip.end,shot.end)-Math.max(clip.start,shot.start)).toFixed(2));
    return ['镜头'+(index+1)+'：【按原片景别·机位·构图】'+seconds+'s，'+shot.action,
      '【配音指令：环境音｜自然环境音｜音效特点：'+(sounds.join('、')||'保留原片同期环境声')+'，音量'+(dialogue.length?2:3)+'】',
      ...dialogue].join('\n');
  });
  return headers.join('\n')+'\n\n'+blocks.join('\n\n');
}
function updatePrompt() {
  const ep=currentEpisode();
  const clip=selectedClip(ep);
  const analysis=ep.analysis||ep.source;
  const duration=Math.max(4,Math.ceil(clip.end-clip.start));
  const body=clip.prompt??storyboardPrompt(analysis,clip,duration);
  $('prompt').value=canonicalCharacterMentions(formatVideoPrompt(body,duration),analysis.characters);
  highlightPrompt();
}
function highlightPrompt(){
  const prompt=$('prompt'),mirror=$('roleMirror');
  const names=referenceOptions().map(({asset})=>assetTitle(asset));
  const pattern=assetMentionPattern(names,true);
  const content=document.createDocumentFragment();
  let end=0;
  for(const match of pattern?prompt.value.matchAll(pattern):[]){
    content.append(prompt.value.slice(end,match.index));
    const mark=document.createElement('mark');
    mark.textContent=match[0];content.append(mark);
    end=match.index+match[0].length;
  }
  content.append(prompt.value.slice(end)+'\n');
  mirror.replaceChildren(content);
  mirror.scrollTop=prompt.scrollTop;
}
function renderVideoReferences(){
  const container=$('videoReferences');
  const add=document.createElement('button');
  add.className='ref-add';
  add.dataset.demoTool='refs';
  add.textContent='＋ 选择参考素材';
  container.replaceChildren(add);
  for(const {asset,type,ready} of referenceOptions()){
    const tile=document.createElement('div');
    tile.className='ref-tile';
    const name=document.createElement('span');
    name.textContent=assetTitle(asset);
    const detail=document.createElement('small');
    const url=generatedPictures.get(asset.id);
    detail.textContent=type+(ready?'':url?' · 仅本地预览':' · 待生成');
    if(url){
      const image=document.createElement('img');
      image.alt='';
      image.onerror=()=>{image.remove();detail.textContent=type+' · 预览暂不可用';};
      image.src=url;
      tile.append(image);
    }
    const mention=document.createElement('button');
    mention.type='button';mention.textContent='@';mention.title='插入 '+assetTitle(asset);
    mention.setAttribute('aria-label',mention.title);
    mention.onclick=()=>{
      const prompt=$('prompt');
      prompt.setRangeText('@'+assetTitle(asset)+' ',prompt.selectionStart,prompt.selectionEnd,'end');
      prompt.focus();prompt.oninput();
    };
    tile.append(name,detail,mention);
    container.append(tile);
  }
}
function referenceOptions(){
  const ep=currentEpisode();
  if(!ep)return [];
  const source=ep.analysis||ep.source;
  return [['角色',source.characters],['场景',source.scenes],['道具',source.objects]].flatMap(([type,items])=>
    items.map(asset=>({type,asset,ready:Boolean(mediaProviders.httpsMedia(generatedPictures.get(asset.id)))})));
}
async function preparePreviousFrame(previous,service,update){
  const source=previous.clip;
  let firstFrame=source.tailFrameUrl;
  let videoUrl=previous.url;
  if(source.completedTask&&sameService(source.completedTask.service,service)){
    update('正在读取上一段生成回执…');
    const result=await mediaProviders.queryVideo(service,source.completedTask.id).catch(()=>null);
    videoUrl=result?.url||videoUrl;
    firstFrame=result?.tailFrameUrl||firstFrame;
  }
  if(!firstFrame)firstFrame=await firstFrameFor(service,videoUrl,update);
  if(source.videoUrl===previous.url){
    source.tailFrameUrl=firstFrame;
    const version=videoVersionsFor(source)[source.adoptedVersion];
    if(version)version.tailFrameUrl=firstFrame;
    await saveProject();
  }
  return firstFrame;
}
function mountVideoReferencePicker(clip,panel){
  const limit=mediaProviders.maxVideoReferenceImages;
  const groups=new Map();
  for(const {type,asset,ready} of referenceOptions()){
    const key=ready?generatedPictures.get(asset.id):asset.id;
    if(!groups.has(key))groups.set(key,{ids:[],names:[],ready});
    const group=groups.get(key);
    group.ids.push(asset.id);
    group.names.push(type+' · '+assetTitle(asset)+(type==='角色'&&asset.name!==assetTitle(asset)?'（'+asset.name+'）':''));
  }
  let count=0;
  const choices=[...groups.values()].map(({ids,names,ready})=>{
    const selected=ready&&count<limit&&(!Array.isArray(clip.referenceIds)||ids.some(id=>clip.referenceIds.includes(id)));
    if(selected)count++;
    return '<label class="ref"><input type="checkbox" value="'+safeHtml(ids[0])+'" '+(ready?'data-ready':'disabled')+(selected?' checked':'')+'> '+safeHtml(names.join(' / '))+(ready?'':' · 待生成')+'</label>';
  }).join('');
  panel.innerHTML='<p id="referenceCount" role="status"></p><div class="stack" id="demoReferenceOptions">'+choices+'</div>';
  const options=$('demoReferenceOptions');
  for(const input of options.querySelectorAll('[data-ready]')){
    const preview=new Image();
    preview.className='binding-preview';
    preview.alt='';
    preview.src=generatedPictures.get(input.value);
    input.after(preview);
    const number=document.createElement('span');
    number.className='binding-number';
    preview.after(number);
  }
  const updateCount=()=>{
    const checked=[...options.querySelectorAll('input:checked')];
    $('referenceCount').textContent='已选 '+checked.length+' / '+limit+' 张参考图'+(checked.length===limit?'，取消一张即可替换。':'');
    for(const input of options.querySelectorAll('[data-ready]')){
      input.disabled=!input.checked&&checked.length>=limit;
      const index=checked.indexOf(input);
      input.parentElement.querySelector('.binding-number').textContent=index<0?'':'图片'+(index+1);
    }
    return checked;
  };
  updateCount();
  options.onchange=()=>{
    clip.referenceIds=updateCount().map(input=>input.value);
    saveProject();
  };
}
function referenceDialog(confirm){
  const ordered=filmParts();
  const active=currentEpisode();
  const previous=active&&ordered[ordered.findIndex(part=>part.clip===selectedClip(active))-1];
  if(confirm&&previous){
    const source=previous.clip;
    const waiting=Boolean(source.videoTask);
    const canContinue=previous.ready&&!waiting&&!source.videoJob;
    const message=waiting?'正在等待视频任务 '+source.videoTask.id+' 的结果。':
      source.videoJob?'正在处理，请稍后再试。':previous.ready?'的转绘成片已就绪。':
      '尚无转绘视频，请先完成该片段。';
    openDemoDialog('接续上一段生成','<p>'+safeHtml(previous.label+' '+message)+'</p>'+
      (waiting?'<button id="queryPreviousVideo">查询上一段任务</button>':'')+
      '<button class="primary" id="confirmDemoVideo">接续生成</button><p id="demoReferenceStatus" role="status"></p>');
    $('confirmDemoVideo').disabled=!canContinue;
    $('confirmDemoVideo').onclick=generateDemoVideo;
    if(canContinue){
      const mode=document.createElement('select');
      mode.id='continuityMode';
      mode.add(new Option('视频直链接续','video'));
      mode.add(new Option('精确尾帧接续','frame'));

      const label=document.createElement('label');
      label.className='field';label.textContent='接续方式';label.append(mode);
      $('confirmDemoVideo').before(label);
      const panel=document.createElement('div');
      $('confirmDemoVideo').before(panel);
      mountVideoReferencePicker(selectedClip(active),panel);
      mode.value=source.tailFrameUrl&&!panel.querySelector('input:checked')?'frame':'video';
      const describe=()=>{
        panel.hidden=mode.value==='frame';
        $('demoReferenceStatus').textContent=panel.hidden
          ?'精确尾帧模式只提交上一段尾帧。需要绑定角色参考图时，请选择视频直链接续。'
          :'提交上一段成片直链，以及下方勾选的角色、场景和道具参考图。';
      };
      mode.onchange=describe;describe();
    }
    if(waiting){
      const button=$('queryPreviousVideo');
      const check=async()=>{
        button.disabled=true;
        $('demoReferenceStatus').textContent='正在查询已提交的任务…';
        await refreshClipTask(source);
        if(!button.isConnected||!$('demoDialog').open)return;
        if(!source.videoTask){
          referenceDialog(true);
          if(!source.videoUrl)$('demoReferenceStatus').textContent=source.videoMessage;
          return;
        }
        $('demoReferenceStatus').textContent=source.videoMessage;
        button.disabled=false;
      };
      button.onclick=check;
      if(!source.videoJob&&sameService(source.videoTask.service,mediaServices.video))check();
    }
    return;
  }
  if(!active)return;
  const clip=selectedClip(active);
  openDemoDialog(confirm?'提交视频转绘':'参考素材','<div id="videoReferencePicker"></div>'+
    (confirm? ('<label class="field">原片片段 HTTPS 地址（可选）<input type="url" id="referenceVideoUrl" placeholder="填写云端可访问的当前片段地址"></label>')+'<p class="note">'+(mediaServices.video?'提交至已配置的视频服务，由供应商计费。参考图需使用真实生图返回的 HTTPS 链接。':'请先在右侧模型设置中配置视频服务。')+'</p><button id="confirmDemoVideo" class="primary">提交视频生成</button><p id="demoReferenceStatus" role="status"></p>':''));
  mountVideoReferencePicker(clip,$('videoReferencePicker'));
  if(confirm){
    $('referenceVideoUrl').value=selectedClip(currentEpisode()).referenceVideoUrl||'';
    $('confirmDemoVideo').onclick=generateDemoVideo;
  }
}
function setTextService(service) {
  textService = service;
  $('parse').textContent = service ? '调用文本解析（计费）' : '解析原片 · 生成 JSON';
  $('parse').disabled = !currentEpisode()||currentEpisode().parsing;
  $('parseStatus').textContent = service ? '已配置文本服务。' : '上传原片后，请配置支持视频和音频输入的文本模型。';
}
async function analyzeFilm({endpoint, model, key},title,file,duration,onStage) {
  const star = endpoint.hostname === 'ai-tools.xingyao-mcn.cn';
  const headers = {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'};
  if (star) {
    headers.Accept = 'text/event-stream';
    headers['Idempotency-Key'] = crypto.randomUUID();
  }
  const url=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(Error('无法读取原片文件。'));
    reader.readAsDataURL(file);
  });
  const instruction='联合分析视频画面与原声音轨，禁止虚构。只输出简体中文 JSON：summary 字符串，shots 数组含 start、end（秒）、action；characters、scenes、objects 各为数组，包含 name、description，角色可加 englishName 和 referenceTime（原片中角色清晰可见的秒数，只闻其声或看不清时填 null）；audio_cues 数组含 start、end、speaker、text（原对白）、english（英文翻译）、sound。没有的类用空数组。保留真实发型服装与关键道具，听不清的对白留空。总时长 '+duration+' 秒。';
  const assetInstructions='按以下三类资产模板提取 description。整份结果仍返回上述单个 JSON；模板中的数组格式只适用于对应分类。作品所选风格和比例优先。场景只写无人空间，人物及动作写入角色或镜头。作品风格：'+$('style').selectedOptions[0].textContent+'。图片比例：'+$('imageRatio').value+'。';
  const known=[...assetLibrary.values()].filter(row=>row.url&&!row.standalone).map(({id,type,name,englishName,description})=>({id,type,name,englishName,description}));
  const continuity='已知资产：'+JSON.stringify(known)+'。只提取本集实际出现的资产；若根据画面与上下文确认是同一角色、场景或道具，在该项 libraryId 填对应 id，沿用其名称。不同人物或不同地点不要合并。同一本书按书名统一建档，名称使用《书名》，保留卷号及版本差异。';
  onStage('已读取原片，正在等待模型解析画面和原声');
  const messages=[{role:'user',content:[{type:'text',text:[instruction,assetInstructions,continuity,JSON.stringify(assetReferenceDocuments)].join('\n')},{type:'video_url',video_url:{url}}]}];
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({model, stream: star, messages}),
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(90000)
    });
  } catch (error) {
    throw Error(error.name === 'TimeoutError' ? '文本接口响应超时。请核对供应商任务状态后再试。'
      : '浏览器无法连接文本接口。请检查地址、网络，以及服务商是否允许网页跨域访问。');
  }
  if (!response.ok) {
    if(response.status===402){
      throw Error('文本服务拒绝本次计费（HTTP 402）。请到文本供应商后台检查余额、可用额度和线路计费状态，处理后重新解析。');
    }
    if (response.status === 401 || response.status === 403) {
      const error = new Error(response.status === 401
        ? '文本服务拒绝了当前 API Key，请更新密钥后重新应用配置。'
        : '文本服务拒绝访问，请检查 API Key 是否有权使用所选模型。');
      error.code='TEXT_AUTH';
      throw error;
    }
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
  onStage('正在校验分镜和资产数据');
  const valid = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 1500 && !value.includes(key);
  const validRange=item=>item&&Number.isFinite(item.start)&&Number.isFinite(item.end)&&item.start>=0&&item.start<duration&&item.end>item.start;
  const range=item=>({start:item.start,end:Math.min(duration,item.end)});
  if(!valid(analysis?.summary)||!Array.isArray(analysis.shots)||!analysis.shots.length||
    !analysis.shots.every(shot=>validRange(shot)&&valid(shot.action))||
    !['characters','scenes','objects','audio_cues'].every(key=>Array.isArray(analysis[key]))){
    throw Error('模型未返回完整的原片解析 JSON，请核对模型是否支持视频与音频。');
  }
  const clean=value=>valid(value)?value:'';
  const normalized={title,summary:analysis.summary,
    shots:analysis.shots.map(shot=>({...range(shot),action:shot.action})),
    audio_cues:analysis.audio_cues.filter(validRange).map(cue=>({...range(cue),speaker:clean(cue.speaker),text:clean(cue.text),english:clean(cue.english),sound:clean(cue.sound)}))};
  for(const group of Object.values(assetKeys)){
    normalized[group]=analysis[group].filter(item=>valid(item?.name)&&valid(item.description)).map(item=>({
      id:crypto.randomUUID(),name:item.name,description:item.description,libraryId:clean(item.libraryId),aliases:(Array.isArray(item.aliases)?item.aliases:String(item.aliases||'').split(/[,，、]/)).filter(valid),englishName:clean(item.englishName),
      referenceTime:group==='characters'&&Number.isFinite(item.referenceTime)&&item.referenceTime>=0&&item.referenceTime<duration
        ?item.referenceTime:null
    }));
  }
  const books=new Set();
  normalized.objects=normalized.objects.filter(asset=>{
    const title=bookTitleKey(asset,'道具');
    if(!title)return true;
    if(books.has(title))return false;
    books.add(title);
    return true;
  });
  return normalized;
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
const videoPreviews=new WeakMap();
function videoVersionsFor(clip){
  if(!clip.videoVersions?.length&&clip.videoUrl){
    const {videoUrl,linkedFrom,tailFrameUrl,completedTask}=clip;
    clip.videoVersions=[{videoUrl,linkedFrom,tailFrameUrl,completedTask}];
    clip.adoptedVersion=0;
  }
  return clip.videoVersions||[];
}
function adoptVideoVersion(clip,index){
  const version=videoVersionsFor(clip)[index];
  if(!version)return;
  const {videoUrl,linkedFrom,tailFrameUrl,completedTask}=version;
  Object.assign(clip,{videoUrl,linkedFrom,tailFrameUrl,completedTask,video:true,adoptedVersion:index});
  videoPreviews.delete(clip);
}
function recordVideoVersion(clip,result,task,service){
  const versions=videoVersionsFor(clip);
  versions.push({videoUrl:result.url,linkedFrom:task.linkedFrom,tailFrameUrl:result.tailFrameUrl,
    completedTask:{id:task.id,service:publicService(service)}});
  clip.videoVersions=versions;
  adoptVideoVersion(clip,versions.length-1);
}
function renderVideoHistory(clip){
  const history=$('demoHistory');
  const versions=videoVersionsFor(clip);
  const current=videoPreviews.get(clip)??clip.adoptedVersion;
  history.replaceChildren();
  if(!versions.length){
    history.textContent=clip.videoTask?'已提交任务 '+clip.videoTask.id:'尚无版本';
    return;
  }
  for(const [index] of versions.entries()){
    const button=document.createElement('button');
    button.type='button';
    button.textContent='v'+(index+1)+(index===clip.adoptedVersion?' · 已采用':'');
    button.setAttribute('aria-pressed',String(index===current));
    button.onclick=()=>{videoPreviews.set(clip,index);previewVideo();};
    history.append(button);
  }
  if(current!==clip.adoptedVersion){
    const use=document.createElement('button');
    use.type='button';use.textContent='采用 v'+(current+1);
    use.onclick=()=>{adoptVideoVersion(clip,current);previewVideo();saveProject();};
    history.append(use);
  }
}
function previewVideo() {
  const episode=currentEpisode();
  if(!episode)return;
  const ep=selectedClip(episode);
  const video = $('generatedVideo');
  const url = videoVersionsFor(ep)[videoPreviews.get(ep)]?.videoUrl||ep.videoUrl;
  if (video.getAttribute('src') !== (url || null)) {
    video.pause();
    if (url) video.src=url;
    else video.removeAttribute('src');
  }
  video.hidden=!url;
  $('openGenerated').hidden=!url;
  if(url)$('openGenerated').href=url;
  else $('openGenerated').removeAttribute('href');
  $('waitingVideo').hidden = ep.video;
  $('playCompare').disabled = !ep.video;
  $('refreshDemo').disabled=(!ep.video&&!ep.videoTask)||ep.videoJob;
  $('generateVideo').disabled=ep.videoJob||Boolean(ep.videoTask);
  taskButton($('generateVideo'),ep.videoJob?'处理中':ep.videoTask?'任务已提交':'生成',(ep.videoJob||ep.videoTask)?(ep.videoMessage||'视频任务处理中'):'');
  syncEpisodeList();
  $('videoStatus').textContent=ep.videoMessage||'';
  renderVideoHistory(ep);
}

stepButtons.forEach(button => button.addEventListener('click', () => {
  const step=Number(button.dataset.step);
  if(state.step===-1&&step===0&&splitDraft.length)acceptSplit();
  else showStep(step);
}));
filters.forEach(button => button.addEventListener('click', () => { state.type = button.dataset.type; showAsset(); saveProject(); }));
$('next').onclick = () => state.step===-1?acceptSplit():showStep(state.step + 1);
$('back').onclick = () => showStep(state.step===3?currentEpisode().unlocked:state.step-1);
$('parse').onclick = async () => {
  const service = textService;
  const ep=currentEpisode();
  if(!ep)return;
  if(!service){
    promptForTextKey('请填写文本 API Key，选择支持视频与音频的模型，再点「应用配置」。');
    return;
  }
  ep.parsing=true;ep.parseStage='正在读取原片文件';
  parseFeedback(ep);
  ep.parseError='';
  $('parse').disabled = true;
  $('parseBadge').textContent='正在解析';
  $('parseStatus').textContent=ep.parseStage;
  try {
    const result=await analyzeFilm(service,ep.source.title,ep.file,ep.duration,stage=>{ep.parseStage=stage;parseFeedback(ep);});
    if(service!==textService)return;
    ep.analysis=result;
    for(const clip of ep.clips)clip.prompt=null;
    ep.unlocked=episodeAssets(result).length?1:2;
    syncLibraryImages();
    if(ep!==currentEpisode()){saveProject();return;}
    $('json').textContent = JSON.stringify(ep.analysis, null, 2);
    $('jsonToggle').disabled=$('downloadAnalysis').disabled=false;
    $('parseBadge').textContent='✓ 已生成 JSON 资产';
    $('parseStatus').textContent = '原片解析完成' + ' · '+result.shots.length+' 个镜头 · '+result.characters.length+' 个角色 · '+result.scenes.length+' 个场景 · '+result.objects.length+' 个道具';
    if(state.step===0){
      state.type=Object.keys(assetKeys).find(type=>result[assetKeys[type]].length)||'角色';
      showStep(1);
    }else showStep(state.step);
  } catch (error) {
    if(service===textService){
      ep.parseError=error.message;
      if(ep===currentEpisode()){
        $('parseBadge').textContent='解析失败';
        if(error.code==='TEXT_AUTH')promptForTextKey(error.message);
        else $('parseStatus').textContent=error.message;
      }
    }
  } finally {
    ep.parsing=false;parseFeedback(ep);
    if(ep===currentEpisode())$('parse').disabled=false;
  }
};
function characterSheetLayout(ratio){
 return [
  '按以下统一定妆版式出图。单张 '+ratio+' 画布，纯白背景（#FFFFFF），不出现文字。',
  '第一优先级：整张图恰好有两个头，全部在左侧两个肖像格。右侧三格是服装商品展示，衣领内为空，衣领到各格顶端全是纯白底。',
  '【左半】约占2/5，上下排列同一角色两张头肩特写。头部占格子高度约7成，头顶到下巴完整显示不裁切，四周仅留少量边距，五官与发型清晰。',
  '图1（上）：正面特写。',
  '图2（下）：90度正侧面特写，展示左脸侧颜，鼻尖朝画面左边缘，禁止展示右脸。',
  '【右半】约占3/5，三个从空领口到鞋底的服装版型视图，从左到右为正面、正侧面、背面。',
  '必须完全移除头部和脖子，颈部领口直接空出来。三个衣领上方均不得有头、脸、头发、发冠、耳朵、颈部皮肤或人台颈柱。',
  '必须保留完整的躯干、双臂、双手（十指清晰）和双腿。双手空手，自然下垂贴于体侧，突出服装版型与材质。',
  '侧面立绘为标准90度正侧面，脚尖与胸口朝画面左边缘，仅见左手臂，双腿并拢重叠，禁止朝右、3/4侧面与45度侧背。',
  '三个立绘等高等宽等间距，脚底同线、肩线同高、领口同高，身体大小一致，如同原地转身。',
  '所有格子服装、配色、配饰完全一致，多视角高度统一。'
 ].join('\n');
}
function assetImagePrompt(asset, type, style, ratio){
  const description=asset.name+'。'+asset.description+'。'+style+(ratio==='auto'?'':'，画面比例 '+ratio);
  if(type==='场景')return ['无人场景空镜，只呈现空间、陈设、材质、前中远景和光照。',description,'从描述中仅提取场地信息。移除所有人物、外星角色、人形剪影、手部、人影与人物倒影。'].join('\n');
  if(type==='道具')return [description,'纯白背景独立静物展示，突出结构、材质与使用痕迹，画面无持物者或手部。'].join('\n');
  return [characterSheetLayout(ratio==='auto'?'16:9':ratio),description,
    '沿用原片发型、发长、发色及束发方式。五官与发型描述仅用于左列头像，右列服装从空领口画到鞋底。'
  ].join('\n\n');
}
$('generateAssets').onclick=()=>generateAssetImages();
async function generateAssetImages(singleAsset){
  if(assetBatchRunning)return;
  const ep=currentEpisode(),service=mediaServices.image;
  if(!ep)return;
  if(!service){
    promptForImageKey(ep,'请填写图片 API Key，选择可用模型及线路，再点「应用配置」。');
    return;
  }
  const ratio=$('imageRatio').value;
  const style=$('style').selectedOptions[0].textContent;
  assetBatchRunning=ep.assetJob=true;
  ep.assetError='';
  showAsset();
  try {
    const groups=ep.analysis||ep.source;
    syncLibraryImages();
    const queue=singleAsset?[singleAsset]:episodeAssets(groups).filter(asset=>!pictureReady(asset));
    for(const [index,asset] of queue.entries()) {
      if(!singleAsset&&pictureReady(asset))continue;
      const pending=pendingPictures.get(asset.id);
      const task=sameService(pending?.service,service)&&!pending.terminal ? {...pending,service} :
        {service,order:crypto.randomUUID(),prompt:assetImagePrompt(asset,groups.characters.includes(asset)?'角色':groups.scenes.includes(asset)?'场景':'道具',style,ratio),ratio};
      pendingPictures.set(asset.id,task);
      if(service.star)await saveProject();
      ep.activeAsset=asset.id;
      const progress=message=>{
        const feedback=(index+1)+' / '+queue.length+' · '+assetTitle(asset)+' · '+message;
        if(ep.assetProgress===feedback)return;
        ep.assetProgress=feedback;task.feedback=message;
        syncEpisodeList();
        if(ep===currentEpisode()&&state.step===1)showAsset();
      };
      progress('正在请求图片服务…');
      try{
        const url=await mediaProviders.image(service,task.prompt,task.ratio,task,saveProject,progress);
        storeAssetImage(asset,Object.keys(assetKeys).find(type=>groups[assetKeys[type]].includes(asset)),url,task);
      }catch(error){
        task.feedback=error.message;
        if(!task.id&&(error.code==='IMAGE_RATIO'||[400,404,422].includes(error.status)))pendingPictures.delete(asset.id);
        throw error;
      }
      pendingPictures.delete(asset.id);
      saveProject();
    }
  } catch(error) {
    ep.assetError=error.message;
    if(ep===currentEpisode()&&state.step===1&&[401,403].includes(error.status)){
      promptForImageKey(ep,error.message+' 请核对图片 Key 和线路权限。');
    }
  } finally {
    assetBatchRunning=ep.assetJob=false;ep.activeAsset=null;ep.assetProgress='';syncEpisodeList();
    if(episodeAssets(ep.analysis||ep.source).every(pictureReady))ep.unlocked=2;
    if(state.step===1)showStep(1);
    if(state.step===2)renderVideoReferences();
    saveProject();
  }
};
$('generateVideo').onclick = () => referenceDialog(true);
function bindVideoReferences(prompt,urls){
  const options=referenceOptions().filter(({ready})=>ready);
  const references=urls.map((url,index)=>({
    label:'图片'+(index+1),
    assets:options.filter(({asset})=>generatedPictures.get(asset.id)===url)
  }));
  const roleLabels=new Map();
  const ambiguousNames=new Set();
  for(const {label,assets} of references){
    for(const {asset,type} of assets){
      if(type!=='角色')continue;
      const names=[asset.name,asset.englishName,...(asset.aliases||[])];
      for(const name of names.filter(name=>typeof name==='string'&&name.trim().length>=2)){
        if(roleLabels.has(name)&&roleLabels.get(name)!==label)ambiguousNames.add(name);
        else roleLabels.set(name,label);
      }
    }
  }
  for(const name of ambiguousNames)roleLabels.delete(name);
  prompt=mapPromptMentions(prompt,assetMentionPattern([...roleLabels.keys()]),
    (_,name)=>name+'（'+roleLabels.get(name)+'）');
  const explicitAssets=new Map();
  for(const {label,assets} of references){
    for(const {asset,type} of assets){
      if(type!=='角色')explicitAssets.set(assetTitle(asset),label);
    }
  }
  prompt=mapPromptMentions(prompt,assetMentionPattern([...explicitAssets.keys()],true),
    (_,name)=>name+'（'+explicitAssets.get(name)+'）');
  const bindings=references.map(({label,assets})=>label+'对应'+assets.map(({type,asset})=>
    type+'「'+[...new Set([asset.name,assetTitle(asset)])].join(' / ')+'」').join('、'));
  return prompt.replace(promptField,promptField+'\n参考素材对应关系：'+bindings.join('；')+'。每个角色的身份、脸型、肤色、发色、发型和服装以对应图片为准，跨镜头保持一致。');
}
async function generateDemoVideo(){
  const prompt=$('prompt').value.trim();
  if (!prompt) {
    $('demoReferenceStatus').textContent = '请先填写视频提示词。';
    return;
  }
  const selected=[...document.querySelectorAll('#demoReferenceOptions input:checked:not(:disabled)')];
  const episode=currentEpisode(),ep=selectedClip(episode),service=mediaServices.video;
  if(!service){$('demoReferenceStatus').textContent='请先配置视频模型。';return;}
  const link=$('referenceVideoUrl')?.value.trim()||'';
  if(link&&!mediaProviders.httpsMedia(link)){$('demoReferenceStatus').textContent='原片参考地址必须是 HTTPS。';return;}
  if(ep.videoJob||ep.videoTask)return;
  const ordered=filmParts();
  const previous=ordered[ordered.findIndex(part=>part.clip===ep)-1];
  if(previous&&(!previous.ready||previous.clip.videoTask||previous.clip.videoJob)){$('demoReferenceStatus').textContent='请先完成上一段转绘。';return;}
  const mode=$('continuityMode')?.value;
  const refs=mode==='frame'?[]:selected.map(item=>mediaProviders.httpsMedia(generatedPictures.get(item.value)));
  const submit=$('confirmDemoVideo'),status=$('demoReferenceStatus');
  ep.videoJob=true;
  submit.disabled=true;
  $('generateVideo').disabled=true;
  const update = message => {
    status.textContent=ep.videoMessage=message;syncEpisodeList();
    if(currentEpisode()&&ep===selectedClip(currentEpisode()))previewVideo();
  };
  update('正在提交视频任务…');
  try {
    const duration=Math.max(4,Math.ceil(ep.end-ep.start));
    const normalizedPrompt=canonicalCharacterMentions(formatVideoPrompt(prompt,duration),(episode.analysis||episode.source).characters);
    let firstFrame,referenceVideo=link,videoPrompt=normalizedPrompt;
    if(previous){
      if(mode==='video'){
        referenceVideo=previous.url;
        const task=previous.clip.completedTask;
        if(task&&sameService(task.service,service)){
          update('正在获取最新成片直链…');
          const result=await mediaProviders.queryVideo(service,task.id).catch(()=>null);
          referenceVideo=result?.url||referenceVideo;
        }
        videoPrompt=normalizedPrompt.replace(promptField,promptField+'\n视频1是上一段已完成的成片。参考结尾的动作、站位和镜头衔接，只生成以下新片段。角色外观优先使用各自对应的参考图片。');
      }else{
        update('正在提取'+previous.label+'的尾帧…');
        firstFrame=await preparePreviousFrame(previous,service,update);
      }
      const fresh=filmParts();
      const before=fresh[fresh.findIndex(part=>part.clip===ep)-1];
      if(!before?.ready||before.clip.videoTask||before.clip.videoJob||before.url!==previous.url)throw Error('上一段已变动，请重新提交。');
      update(firstFrame?'正在提交首帧接续任务…':'正在提交上一段成片直链…');
    }
    if(refs.length)videoPrompt=bindVideoReferences(videoPrompt,refs);
    if(!previous)ep.referenceVideoUrl=link;
    const id=await mediaProviders.submitVideo(service,videoPrompt,$('videoRatio').value,refs,duration,referenceVideo,firstFrame);
    ep.videoTask={id,service:publicService(service),linkedFrom:previous?.url};
    if(submit.isConnected)$('demoDialog').close();
    update('已提交任务 '+id+'，点击「刷新任务」查询结果。');
  } catch(error) {
    update(error.message);
  } finally {
    submit.disabled=false;
    ep.videoJob=false;syncEpisodeList();if(state.step===3)renderFilm();
    if(currentEpisode()&&ep===selectedClip(currentEpisode()))previewVideo();
    saveProject();
  }
}
$('playCompare').onclick = () => {
  const episode=currentEpisode(),clip=selectedClip(episode);
  if(!clip.videoUrl)return;
  const result=$('generatedVideo');
  result.currentTime=0;
  result.play().catch(()=>{$('videoStatus').textContent='请使用新片播放器的播放按钮。';});
  if($('sync').checked&&episode.file){
    const original=$('originalUpload');
    original.currentTime=clip.start;
    original.play().catch(()=>{});
  }
};
$('clipListItem').onchange=()=>{
  currentEpisode().clipIndex=Number($('clipListItem').value);
  $('generatedVideo').pause();
  showStep(2);
};
$('originalUpload').ontimeupdate=()=>{
  const ep=currentEpisode(),player=$('originalUpload');
  if(ep&&state.step===2&&player.currentTime>=selectedClip(ep).end)player.pause();
};
$('prompt').oninput = () => { selectedClip(currentEpisode()).prompt=$('prompt').value;highlightPrompt();saveProject(); };
$('prompt').onscroll=()=>{$('roleMirror').scrollTop=$('prompt').scrollTop;};
for (const id of ['language','style','imageRatio','videoRatio']) {
  $(id).onchange = () => { if(state.step===1)showAsset(); if(state.step===2){updatePrompt();previewVideo();} saveProject(); };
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
function openUpload(){
  openDemoDialog('上传剧集','<form class="stack" id="episodeUpload">'+
    '<label class="field">选择视频文件<input type="file" accept="video/*,.mp4,.webm,.mov" multiple required></label>'+
    '<small>可批量选择。每集直传解析上限为 18 MB。</small><button class="primary" type="submit">导入所选视频</button>'+
    '<p role="status" id="uploadStatus"></p></form>');
  const form=$('episodeUpload');
  form.onsubmit=async event=>{
    event.preventDefault();
    const files=[...form.querySelector('input').files];
    const button=form.querySelector('button');
    button.disabled=true;
    const start=episodes.length;
    const errors=[];
    try{
      for(const file of files){
        const url=URL.createObjectURL(file);
        $('uploadStatus').textContent='正在读取 '+file.name;
        try{
          if(file.size>18*1024*1024)throw Error('超过 18 MB，请先压缩或裁剪');
          const duration=await readVideoDuration(url);
          episodes.push(makeEpisode({title:file.name.replace(/\.[^.]+$/,''),characters:[],scenes:[],objects:[],shots:[],audio_cues:[]},file,url,duration));
        }catch(error){
          URL.revokeObjectURL(url);
          errors.push(file.name+' · '+error.message);
        }
      }
      if(episodes.length>start){
        if(!$('projectName').value.trim()){
          $('projectName').value=episodes[start].source.title;
          $('projectName').oninput();
        }
        showEpisode(start);
      }
      if(errors.length)$('uploadStatus').textContent=errors.join('；');
      else $('demoDialog').close();
    }finally{button.disabled=false;}
  };
}
function readVideoDuration(url){
  return new Promise((resolve,reject)=>{
    const video=document.createElement('video');
    const end=(error,duration)=>{
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      if(error)reject(Error(error));else resolve(duration);
    };
    const timer=setTimeout(()=>end('读取视频信息超时'),10000);
    video.preload='metadata';
    video.onloadedmetadata=()=>{
      const duration=video.duration;
      end(Number.isFinite(duration)&&duration>0?'':'读取不到有效时长',duration);
    };
    video.onerror=()=>end('浏览器无法播放此文件，请转为 MP4 或 WebM');
    video.src=url;
  });
}
function openManualAsset(){
  const ep=currentEpisode();
  if(!ep?.analysis)return;
  const kind=state.type;
  openDemoDialog('新增'+kind,'<form class="stack" id="manualAsset"><label class="field">名称<input name="assetName" required></label><label class="field">描述<textarea name="description" required></textarea></label><button type="submit" class="primary">添加资产</button></form>');
  $('manualAsset').onsubmit=event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const name=form.elements.assetName.value.trim();
    const description=form.elements.description.value.trim();
    if(!name||!description)return;
    const asset={id:crypto.randomUUID(),name,description};
    ep.analysis[assetKeys[kind]].push(asset);
    $('json').textContent=JSON.stringify(ep.analysis,null,2);
    $('demoDialog').close();
    showAsset();
    saveProject();
  };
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
    openModelSettings();
  }else if(action==='upload'){
    openUpload();
  }else if(action==='refs'){
    referenceDialog(false);
  }else if(action==='batch'){
    openDemoDialog('批量工具','<div class="stack"><button id="demoBatchImages">批量生成本集图片</button></div>');
    $('demoBatchImages').onclick=()=>{
      if((currentEpisode()?.unlocked??0)<1){
        openDemoDialog('批量工具','<p>请先解析本集。</p>');
        return;
      }
      $('demoDialog').close();
      showStep(1);
      $('generateAssets').click();
    };
  }else if(Object.hasOwn(assetKeys,action)){
    showAssetLibrary(action);
  }else if(action==='bills'){
    openDemoDialog('星核账单','<p>调用费用与结算记录请到供应商账号后台查看。</p>');
  }else{
    openManualAsset();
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
  if(kind!=='text'){
    $(kind+'ModelChoice').onclick=()=>{
      openModelSettings(kind);
      panel.querySelector('input[name="key"]').focus();
    };
  }
  panel.innerHTML='<h3>'+label+'供应商与模型</h3><form class="stack">'+
    '<label class="field">'+label+' API 基础地址<input name="base" type="url" value="https://ai-tools.xingyao-mcn.cn'+path+'" required></label>'+
    '<label class="field">API Key<input name="key" type="password" autocomplete="off" spellcheck="false" required></label>'+
    '<label class="field">'+(isImage?'可用模型与线路':'可用模型')+'<select name="catalog"><option value="">填写 Key 后刷新模型目录</option></select></label>'+
    '<button type="button" data-refresh>刷新模型目录</button>'+
    '<details class="fold"><summary>高级设置</summary><div class="stack">'+
    '<label class="field">手动模型编码<input name="model" value="'+defaultModel+'"></label>'+
    (isImage?'<label class="field">星核线路 ID<input name="route" type="text" placeholder="从模型目录选择，或填写线路编码" spellcheck="false"></label>':'')+
    '</div></details>'+
    '<div class="settings-save"><button type="submit" class="primary">应用配置</button> <button type="button" data-clear hidden>清除配置</button></div>'+
    '</form><p class="note" role="status">当前使用'+label+'服务尚未配置。</p>'+
    '<p class="note">应用后，密钥和模型设置会保存在当前浏览器。点击「清除配置」可移除。真实调用由供应商计费。</p>';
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
  const resetCatalog=(clearRoute=true)=>{
    choices.replaceChildren(new Option('刷新模型目录后选择',''));
    rows=[];
    if(isImage&&clearRoute)form.elements.route.value='';
  };
  form.elements.base.addEventListener('input',()=>resetCatalog());
  form.elements.key.addEventListener('input',()=>resetCatalog(rows.length>0));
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
  const update=(service,displayName=service?.model)=>{
    if(kind==='text')setTextService(service);
    else mediaServices[kind]=service;
    if(!service){
      form.elements.key.value='';
      resetCatalog();
    }
    clear.hidden=!service;
    status.textContent=service?'密钥已应用 · '+displayName+' · '+new URL(service.endpoint).hostname:label+'服务尚未配置。';
    if(kind!=='text'){
      $(kind+'ModelValue').textContent=displayName||'配置'+label+'模型';
      $(kind+'ModelChoice').title=displayName||'';
    }
    if(kind==='video'){
      $('activeVideoModel').textContent=displayName||'未配置视频模型';
      $('videoCost').textContent=service?'调用由供应商计费':'请先配置视频模型';
      renderVideoReferences();
    }else if(kind==='image'&&state.step===1){currentEpisode().assetError='';showAsset();}
  };
  form.onsubmit=event=>{
    event.preventDefault();
    try{
      const draft=read();
      const picked=draft.catalog===''?null:rows[Number(draft.catalog)];
      const previous=modelDrafts[kind];
      const matching=picked?.model===draft.model&&(!isImage||String(picked.route??'')===(draft.route??''));
      const sameModel=previous?.base===draft.base&&previous.model===draft.model&&previous.route===draft.route;
      const supportedRatios=(matching&&picked.supportedRatios)||(sameModel&&previous.supportedRatios)||[];
      const service=mediaProviders.configure(kind,{...draft,supportedRatios});
      const displayName=matching ? choices.selectedOptions[0].textContent :
        (sameModel&&previous.displayName)||[draft.model,isImage&&service.star&&'线路 '+draft.route].filter(Boolean).join(' · ');
      modelDrafts[kind]={base:draft.base,model:draft.model,key:draft.key,route:draft.route,displayName,supportedRatios};
      update(service,displayName);
      saveProject();
    }
    catch(error){status.textContent=error.message==='Invalid URL'?'请输入有效的 HTTPS 基础地址。':error.message;}
  };
  clear.onclick=()=>{update(null);delete modelDrafts[kind];saveProject();};
  restoreModelSettings[kind]=draft=>{
    for(const field of ['base','model','route','key']){
      if(form.elements[field]&&typeof draft[field]==='string')form.elements[field].value=draft[field];
    }
    modelDrafts[kind]=draft;
    if(draft.key){
      try{
        const service=mediaProviders.configure(kind,draft);
        const displayName=draft.displayName||draft.model;
        rows=[{model:draft.model,route:draft.route,supportedRatios:draft.supportedRatios}];
        choices.replaceChildren(new Option(displayName,'0'));
        choices.value='0';
        update(service,displayName);
        return;
      }catch(error){status.textContent='已恢复配置，请检查：'+error.message;clear.hidden=false;}
    }else if(draft.model){
      status.textContent='已恢复 '+draft.model+'，首次使用新版请填写 API Key 后应用。';
    }
    if(kind!=='text'&&draft.model)$(kind+'ModelValue').textContent=draft.model+' · 核对配置';
  };
}
const modelTabs=document.querySelectorAll('[data-model-tab]');
function selectModelTab(kind){
  for(const tab of modelTabs){
    const active=tab.dataset.modelTab===kind;
    tab.setAttribute('aria-selected',String(active));
    $(tab.dataset.modelTab+'Panel').hidden=!active;
  }
}
function openModelSettings(kind){
  if(kind)selectModelTab(kind);
  if(!$('dialog').open)$('dialog').showModal();
}
function promptForTextKey(message){
  $('parseStatus').textContent=message;
  const panel=$('textPanel');
  panel.querySelector('[role="status"]').textContent=message;
  openModelSettings('text');
  panel.querySelector('input[name="key"]').focus();
}
function promptForImageKey(ep,message){
  ep.assetError=message;
  showAsset();
  openModelSettings('image');
  const panel=$('imagePanel');
  panel.querySelector('[role="status"]').textContent=message;
  panel.querySelector('input[name="key"]').focus();
}
for(const tab of modelTabs){
  tab.onclick=()=>selectModelTab(tab.dataset.modelTab);
}
$('jsonToggle').onclick=()=>{
  $('json').hidden=!$('json').hidden;
  $('jsonToggle').textContent=$('json').hidden?'查看 JSON 结构':'收起 JSON 结构';
};
$('projectName').oninput=()=>{$('title').textContent=$('projectName').value.trim()||'未命名作品';saveProject();};
$('refreshDemo').onclick=()=>refreshClipTask(selectedClip(currentEpisode()));
async function refreshClipTask(ep){
  if(ep.videoJob)return;
  const task=ep.videoTask;
  if(!task) {
    $('videoStatus').textContent=ep.videoUrl?'视频已生成。':'暂无已完成任务。';
    return;
  }
  const service=mediaServices.video;
  if(!sameService(task.service,service)){
    openModelSettings('video');
    $('videoPanel').querySelector('[role="status"]').textContent='请填入原任务所用视频模型的 API Key 并应用，以继续查询任务 '+task.id+'。';
    return;
  }
  ep.videoJob=true;
  if(currentEpisode()&&ep===selectedClip(currentEpisode()))previewVideo();
  try {
    const result=await mediaProviders.queryVideo(service,task.id);
    ep.videoMessage='任务 '+task.id+' 尚未完成，可以稍后刷新。';
    if(result.url || result.failed) {
      ep.videoTask=null;
      ep.videoMessage=result.failed?'视频任务失败，请在供应商后台核对任务 '+task.id+'。':'新片已生成，可播放对照。';
      if(result.url)recordVideoVersion(ep,result,task,service);
    }
  }catch(error){ep.videoMessage=error.message;}
  finally {
    ep.videoJob=false;syncEpisodeList();if(state.step===3)renderFilm();
    if(currentEpisode()&&ep===selectedClip(currentEpisode()))previewVideo();
    await saveProject();
  }
}
$('downloadAnalysis').onclick=()=>{
  const analysis=currentEpisode()?.analysis;
  if(!analysis)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(analysis,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download=analysis.title+'.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
restoreProject();
