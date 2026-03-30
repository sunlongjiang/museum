# 博物馆 AI 导览小程序

## 云开发部署

第 5 步完成后，第 6 步按下面执行：

1. 在项目根目录运行共享模块同步：

```bash
bash scripts/sync-shared.sh
```

2. 在微信开发者工具中分别右键上传并部署：
   - `cloudfunctions/identify`
   - `cloudfunctions/chat`
   - `cloudfunctions/passport`

3. 在云开发控制台设置环境变量：
   - `DASHSCOPE_API_KEY`

4. 在云开发控制台创建集合：
   - `artifacts`
   - `passport_stamps`
   - `identification_history`
   - `user_achievements`

5. 首次导入藏品前，先在项目根目录安装脚本依赖：

```bash
npm install
node scripts/import-artifacts.js
```

说明：

- `scripts/import-artifacts.js` 会自动读取 `miniprogram/app.js` 中的 `env`，不需要再手工同步环境 ID。
- 如果后续修改了 `cloudfunctions/shared` 下的公共模块，重新执行一次 `bash scripts/sync-shared.sh` 再上传云函数。
