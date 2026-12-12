# NovaTale · 漫剧转绘

[打开工作台](https://yaweizhaofg-beep.github.io/xinghe-comic-redraw-demo/)

1. 在「切分集」打开上传弹窗，选择完整原片并一键切分。完成后点「下一步」按原片顺序导入。已切好的文件也可以在「原片输入」直接批量上传。每集支持直传解析 18 MB 以内、浏览器可播放的文件。
2. 在右侧「模型设置」应用文本、图片和视频配置。文本模型须支持通过 Chat Completions 读取视频画面与原声音轨。
3. 解析原片，确认资产并生成主图。可导出本集解析 JSON。
4. 进入片段编辑，选择片段并确认提示词和参考图。需要使用原片作为生成参考时，填写当前片段可供模型访问的 HTTPS 地址。
5. 提交后点击「刷新任务」。完成后可播放对照或打开成片。

服务须允许浏览器跨域调用，生成按供应商规则计费。工程、原片、解析结果、提示词和已取得的任务记录自动保存到当前浏览器，刷新后恢复。已应用的模型设置和 API Key 会一同保存在当前浏览器，刷新后恢复。可在各模型设置页点击「清除配置」删除对应的本地密钥。供应商返回的媒体链接有效期由供应商决定。

## 星核接口接入说明（2026-12-11）

**资产确认｜生成角色、场景和道具主图**　通过 GET /openapi/v1/images/models 读取账号可用组合，保存同一行的 model_key 和 route_id。POST /openapi/v1/images/generations 时，比例与尺寸取该行支持值。参考图使用可访问的原图地址，按提示词引用顺序写入 ref_urls。

**图片任务失败｜按原任务号查询**　使用提交账号的 X-API-KEY 调用 GET /openapi/v1/images/tasks/{taskId}。记录 status、error.code、error.message 和 billing.status。仅凭页面“图片生成失败”无法确定原因或退款状态。

**等待、恢复与重新提交**　queued、running 或 submission_unknown 时保留原任务号继续查。failed 时停止轮询，核对错误和积分状态。提交超时且需要恢复同一笔请求时，沿用原路径、请求体和幂等键。成功时从 image_urls 获取成图。

**片段编辑｜Seedance 2.5 Flash 选择 FY**　官方满血版先查 GET /openapi/v1/seedance/models?include_routes=true。2.5 Flash 选择 FY，编码为 doubao-seedance-2-5-flash-261115，支持 480p 或 720p。官方满血版 2.0 Fast 继续选 HS。数字线路 ID 以当前账号目录为准。

**参考素材与视频查单**　在所选 FY 线路分别提交参考图、参考视频合规，取得 ACTIVE 后使用完整 asset_uri。生成时 model 和 model_key 填同一目录编码，参考视频总时长以毫秒填写。按目录线路提交后，用 GET /openapi/v1/seedance/tasks/{taskId} 查视频，成功时读取 content.video_url。详见原手册第 76–79 页。

### 已生成视频的尾帧接续

Seedance 新任务请求返回尾帧，并随工程保存视频任务号和尾帧地址。已有尾帧时默认精确接续；只有成片链接时默认把原始签名地址作为参考视频直接提交，也可选择自动提取尾帧。有些历史生成结果只有带有效期的视频地址。浏览器优先直接读取成片，遇到跨域限制时可通过同一台电脑的媒体读取服务获取视频。运行 `python3 media-reader.py` 启动该服务，它只在 127.0.0.1:18769 监听，只向本项目 GitHub Pages 所在源提供指定火山存储主机的签名视频，不接收供应商密钥。过期且缺少任务号的旧地址无法通过此服务续签。
