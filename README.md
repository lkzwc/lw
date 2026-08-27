# 邻里圈 - 高科麓湾社区小程序

面向小区居民的社区微信小程序，基于微信云开发构建。服务于高科麓湾小区全体业主（一期、二期、三期、四期），提供社区动态、技能墙、拼车、议事厅、活动日历等社区功能。

## 功能模块

### 首页
一键物业/楼管电话、电话本、业主议事厅、捎一段（拼车）、60秒知天下（新闻）、小区时间线、最新公告、技能墙推荐、活动推荐。

### 社区（核心 Tab）
帖子列表（内容 + 图片 + 三连按钮）、发帖（最多6张图片 + 文字，自动识别 #标签）、搜索帖子（正则转义安全搜索）、点赞/评论/转发、评论通知订阅消息。

### 我的（Tab）
云端一键登录（无需 wx.getUserProfile）、用户设置（昵称、头像、期号、楼号）、我的发布、我的点赞、联系开发者。

### 技能墙
技能发布（6大类目、报价、电话）、技能搜索、点赞、浏览量统计。

### 业主议事厅
发起议题、发表讨论、投票表决（赞成/反对）、过期自动标记。

### 活动日历
周视图日历、活动标记、活动发布（标题、日期、地点、图片）、报名/取消报名、活动状态自动判断。

### 小区时间线
问题反馈 / 小区通知 / 建议改进、按期号筛选、评论互动、状态跟踪（待处理→处理中→已解决）。

### 捎一段（拼车）
路线发布（长期/单次）、时间选择器、座位管理、联系车主。

### 电话本
按分类组织（通用、一至四期）、常用电话一键拨打。

## 技术栈

- **前端**: 微信小程序原生框架 + WeUI 组件库
- **后端**: 微信云开发（CloudBase）
- **数据库**: 云开发 JSON 文档数据库（10+ 集合）
- **存储**: 云开发文件存储（图片自动压缩 + hash 去重）
- **工具库**: dayjs（日期处理）
- **订阅消息**: 分场景按需囤票（点击手势内触发，一次最多 3 个模板）

## 项目结构

```
lw/
├── miniprogram/
│   ├── app.js              # 入口（云开发初始化、登录、头像上传）
│   ├── app.json            # 全局配置（24个页面、3个Tab）
│   ├── app.wxss            # 全局样式
│   ├── pages/              # 页面（24个）
│   │   ├── index/          # 首页
│   │   ├── community/      # 社区
│   │   ├── mine/           # 我的
│   │   ├── post-detail/    # 帖子详情
│   │   ├── skill-wall/     # 技能墙
│   │   ├── skill-detail/   # 技能详情
│   │   ├── discuss/        # 议事厅列表
│   │   ├── discuss-detail/ # 议事厅详情
│   │   ├── activity/       # 活动日历
│   │   ├── activity-detail/# 活动详情
│   │   ├── timeline/       # 时间线列表
│   │   ├── timeline-detail/# 时间线详情
│   │   ├── carpool/        # 拼车
│   │   ├── phonebook/      # 电话本
│   │   ├── news/           # 新闻（WebView）
│   │   ├── admin/          # 管理后台
│   │   ├── my-posts/       # 我的发布
│   │   ├── my-likes/       # 我的点赞
│   │   └── ...
│   ├── components/         # 可复用组件
│   │   ├── post-card/      # 帖子卡片
│   │   ├── skill-card/     # 技能卡片
│   │   └── loading/        # 加载状态
│   ├── utils/              # 工具层
│   │   ├── api.js          # 数据库操作封装（9个模块，33+函数）
│   │   ├── util.js         # 通用工具（日期、防抖、登录检查等）
│   │   ├── config.js       # 配置（类目、期号、模板ID等）
│   │   ├── image.js        # 图片压缩 + 并发上传
│   │   └── subscribe.js    # 订阅消息囤票策略
│   ├── styles/             # 全局样式（iconfont等）
│   └── assets/             # 静态资源
├── cloudfunctions/         # 云函数
│   ├── getOpenId/          # 获取用户 OpenID
│   ├── checkContent/       # 内容安全检测（带输入校验）
│   ├── interact/           # 互动操作统一入口（点赞/评论/投票/报名，服务端写库）
│   ├── publish/            # 发布操作统一入口（封禁校验+内容检测+白名单入库）
│   ├── sendSubscribeMessage/ # 发送订阅消息（版本自适应）
│   ├── sendBatchNotice/    # 公告批量推送
│   ├── notifyActivityUsers/ # 活动报名/取消通知
│   ├── remindActivityStart/ # 活动开始提醒（定时触发）
│   ├── getDailyNews/       # 60秒知天下新闻
│   ├── getWeather/         # 天气查询
│   ├── cleanLogs/          # 清理过期日志与订阅票据
│   ├── initDatabase/       # 一键初始化数据库（建集合 + 电话本数据）
│   └── adminOperation/     # 管理操作统一入口（服务端鉴权）
├── scripts/                # 数据迁移脚本
├── DATABASE.md             # 数据库设计文档
└── project.config.json     # 项目配置
```

## 快速开始

### 1. 导入项目
1. 下载[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)
2. 导入项目，AppID: `wxe5255795fa333b60`
3. 确认云开发环境 ID 为 `home-d1g4f2kcnf409bde5`（在 `miniprogram/app.js` 的 `globalData.env`）

### 2. 初始化云开发
1. 在开发者工具中开通云开发
2. 创建数据库集合（详见 [DATABASE.md](./DATABASE.md)）：users、posts、skills、notices、discussions、carpools、activities、timeline、phonebooks、subscriptions、notifications、system_logs
   - 也可以部署 `initDatabase` 云函数后，在管理后台「系统日志」页点「一键初始化」自动完成建集合 + 电话本数据写入
3. 部署云函数：getOpenId、checkContent、sendSubscribeMessage、sendBatchNotice、notifyActivityUsers、cleanLogs、initDatabase

**管理员说明**：users 集合中的首个注册用户会自动成为管理员（isAdmin=true），无需手动配置。

### 3. 配置
- 在 `utils/config.js` 中配置订阅消息模板 ID
- 确保 `assets/icons/` 下有 tabBar 图标（home/home-active/club/club-active/me/me-active）
- 数据库集合权限按 DATABASE.md 中的说明设置

## 数据库设计

详见 [DATABASE.md](./DATABASE.md)，包含 10+ 个集合的字段定义、权限设置和索引建议。

## 架构要点

### API 层设计
- 9 个功能模块：post、comment、skill、user、notice、phonebook、discuss、carpool、activity、timeline
- 公共函数 `enrichWithUserInfo` 批量补充用户信息（自动分批，每批 20 个）
- 所有列表接口 `count()` + `get()` 使用 `Promise.all` 并行查询
- 全部 33+ 函数带 try/catch 错误日志
- 搜索关键词自动转义正则特殊字符

### 点赞系统
- 使用 `_.addToSet` / `_.pull` 原子操作维护 `likedBy` 数组
- API 返回 `{ isLiked, likeCount }` 真实状态，客户端不做乐观计算
- 所有调用方带防连点锁机制

### 评论系统
- 独立 `comments` 集合：评论不再内嵌帖子文档，避免单文档 1MB 上限和列表流量膨胀
- 帖子冗余 `commentCount` 计数；删评论 = 软删除 + 原子 `_.inc(-1)`，无读-改-写竞态
- 评论列表分批并行拉取，突破客户端单次 20 条上限

### 订阅消息囤票
- 分场景按需请求：发帖囤「点赞+评论」、评论囤「回复」、点公告囤「公告」、发活动囤「报名」、报名囤「提醒+取消」
- 所有囤票调用在 tap 处理函数同步开头（微信限制：仅点击手势可触发，一次最多 3 个模板）
- 发送时 miniprogramState 按运行版本动态取值
- 公共模块 `utils/subscribe.js` 统一管理，详见《订阅消息囤票方案.md》

### 图片处理
- `wx.compressImage` 缩放 + 质量压缩，循环降质至 < 500KB
- 批量上传支持 3 并发（Promise.allSettled + 分批）
- 文件名含 hash 去重

### 登录体系
- 纯云端方案，不依赖已废弃的 `wx.getUserProfile`
- 新用户自动创建默认资料（昵称"邻居"）
- 头像和昵称通过"我的"页面的 chooseAvatar 按钮和 nickname 输入框编辑
- 统一登录检查：`util.requireLogin('操作名')` 覆盖所有需要登录的用户操作

## 开发进度

- [x] 项目结构搭建
- [x] 首页开发
- [x] 社区页面（帖子列表、发布、详情、评论、搜索）
- [x] 技能墙（发布、搜索、详情、点赞）
- [x] 我的页面（登录、设置、我的发布/点赞）
- [x] 管理后台（公告/帖子/技能管理）
- [x] 订阅消息通知（分场景按需囤票）
- [x] 业主议事厅（议题、讨论、投票）
- [x] 活动日历（周视图、发布、报名）
- [x] 小区时间线（发布、评论、期号筛选）
- [x] 拼车（发布、筛选、联系车主）
- [x] 电话本（按期号组织）
- [x] 新闻页（WebView）
- [x] 代码质量优化（安全、性能、废弃API迁移、统一登录检查）
- [x] 天气 API 接入（基于 wttr.in，免费无需 API Key）
- [x] 管理操作服务端鉴权（adminOperation 云函数，前端仅控制入口显示）

## 注意事项

1. **域名配置**: request 域名需在小程序后台配置白名单
2. **HTTPS 要求**: 所有网络请求必须使用 HTTPS
3. **内容安全**: 已接入微信内容安全 API，检测失败采用 fail-closed 策略
4. **用户隐私**: 使用用户信息需声明隐私协议
5. **基础库版本**: 建议使用 3.15.2+，已移除所有废弃 API（getUserProfile、createCanvasContext）
6. **云函数部署**: 修改云函数后需在开发者工具中重新上传部署
