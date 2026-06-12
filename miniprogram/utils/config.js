// utils/config.js - 配置文件

module.exports = {
  // 技能墙类目
  skillCategories: [
    { id: 'housekeeping', name: '家政保洁', iconClass: 'icon-wuyebaoxiu' },
    { id: 'repair', name: '维修服务', iconClass: 'icon-gongju' },
    { id: 'tutor', name: '家教辅导', iconClass: 'icon-bangzhuzhongxin' },
    { id: 'moving', name: '搬家服务', iconClass: 'icon-qiche' },
    { id: 'pet', name: '宠物照料', iconClass: 'icon-aixin' },
    { id: 'food', name: '美食预定', iconClass: 'icon-aixin' },
    { id: 'other', name: '其他', iconClass: 'icon-pingjia' }
  ],
  
  // 期号选项（高科麓湾 4 期）
  phases: ['一期', '二期', '三期', '四期'],

  // 期号映射
  phaseMap: { '一期': 'phase1', '二期': 'phase2', '三期': 'phase3', '四期': 'phase4' },

  // 各期楼号
  phaseBuildings: {
    '一期': Array.from({ length: 17 }, (_, i) => `${i + 1}栋`),
    '二期': Array.from({ length: 27 }, (_, i) => `${i + 1}栋`),
    '三期': Array.from({ length: 20 }, (_, i) => `${i + 1}栋`),
    '四期': ['1栋', '2栋', '3栋', '4栋', '5栋', '6栋', '7栋', 'L1', 'L2']
  },
  
  // 天气配置（基于 wttr.in，免费无需 API Key）
  weather: {
    city: '西安'
  },
  
  // 图片上传配置
  upload: {
    maxCount: 6,        // 最大图片数量
    maxSize: 5 * 1024 * 1024, // 最大文件大小 5MB
    maxSizeText: '5MB'
  },
  
  // 分页配置
  pagination: {
    defaultPageSize: 10,
    postPageSize: 10,
    skillPageSize: 10,
    commentPageSize: 20
  },
  
  // 缓存配置
  cache: {
    userInfoExpire: 7 * 24 * 60 * 60 * 1000, // 用户信息缓存7天
    noticeExpire: 30 * 60 * 1000 // 公告缓存30分钟
  },

  /**
   * 订阅消息模板 ID
   *
   * 配置步骤：
   *   1. 登录微信公众平台 → 订阅消息 → 公共模板库
   *   2. 选择对应模板，添加到"我的模板"
   *   3. 将生成的模板 ID 填入下方对应字段
   *
   * 注意事项：
   *   - 模板 ID 为空字符串时，对应通知功能自动跳过不发送
   *   - 模板字段需与代码中 thing1/thing2/time3 等 key 一一对应
   *   - thing 类型字段微信限制最多 20 个字符，超出会自动截断
   */
  subscribeTemplates: {
    /**
     * 评论回复通知
     * 场景：用户发帖后有人评论时，通知帖子作者 / 被回复的评论者
     * 字段：thing1=帖子标题  thing2=回复内容  time3=回复时间
     * 状态：✅ 已配置
     */
    commentReply: '19XJ-vNa8CD9RTDJG42yqTGklIkX0lep2o2CR50yVFI',

    /**
     * 公告发布通知
     * 场景：管理员发布公告时，批量推送给所有持有票据的订阅用户
     * 字段：thing1=公告标题  thing2=公告摘要  time3=发布时间
     * 状态：⏳ 待配置 — 在公众平台后台申请"公告通知"模板后填入
     */
    noticePublish: '',

    /**
     * 活动提醒
     * 场景：活动开始前提醒已报名的用户（暂未实现）
     * 字段：thing1=活动名称  thing2=活动时间  time3=提醒时间
     * 状态：⏳ 待配置 — 在公众平台后台申请"活动提醒"模板后填入
     */
    activityReminder: '',

    /**
     * 活动报名通知
     * 场景：有邻居报名活动时，通知活动发起人
     * 字段：thing1=活动名称  thing2=报名人昵称  time3=报名时间
     * 状态：⏳ 待配置 — 在公众平台后台申请"报名通知"模板后填入
     */
    activityJoin: '',

    /**
     * 活动取消通知
     * 场景：发起人取消活动时，批量通知所有已报名且持有票据的用户
     * 字段：thing1=活动名称  thing2=取消原因  time3=取消时间
     * 状态：⏳ 待配置 — 在公众平台后台申请"活动取消通知"模板后填入
     */
    activityCancel: ''
  }
}