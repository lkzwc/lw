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
     * 评论通知
     * 场景：有人评论帖子时，通知帖子作者
     * 字段：thing1=帖子标题  thing2=评论内容  time3=评论时间
     * 状态：✅ 已配置
     */
    comment: 'C3yJQKzAxdAYKfwI-lrw_-mJDia3OIrlfUHVEuVReOw',

    /**
     * 点赞通知
     * 场景：有人点赞帖子时，通知帖子作者
     * 字段：thing1=帖子标题  thing2=点赞人昵称  time3=点赞时间
     * 状态：✅ 已配置
     */
    like: 'uzdDaajqvWA1sh89H3eKTHTmluk8kVAI9_q2vE_G7O4',

    /**
     * 评论回复通知
     * 场景：有人回复某条评论时，通知被回复的评论者
     * 字段：thing1=帖子标题  thing2=回复内容  time3=回复时间
     * 状态：✅ 已配置
     */
    commentReply: 'sE0wDmm-_TB0V8wpS-xGpJRoDRI85yPkKVkotZeMVWY',

    /**
     * 公告发布通知
     * 场景：管理员发布公告时，批量推送给所有持有票据的订阅用户
     * 字段：thing1=公告标题  thing2=公告摘要  time3=发布时间
     * 状态：✅ 已配置
     */
    noticePublish: 'sCv55m3CcedVMP5xlQLIkWOMeykAdCxupI1dnyWNi50',

    /**
     * 活动提醒
     * 场景：活动当天早上 8 点，由 remindActivityStart 定时云函数推送给所有报名用户
     * 字段：thing1=活动名称  thing2=活动时间地点  time3=提醒时间
     * 状态：✅ 已配置
     */
    activityReminder: 'EDz2mEuqrk8K95WNtJXngqI5_7LHv3G9wNqWk3ypG44',

    /**
     * 活动报名通知
     * 场景：有邻居报名活动时，通知活动发起人
     * 字段：thing1=活动名称  thing2=报名人昵称  time3=报名时间
     * 状态：✅ 已配置
     */
    activityJoin: 'XTIzWW5eSP2e_17IBhDR1797mi5x8VjjrDEjPNQsr4g',

    /**
     * 活动取消通知
     * 场景：发起人取消活动时，批量通知所有已报名且持有票据的用户
     * 字段：thing1=活动名称  thing2=取消原因  time3=取消时间
     * 状态：✅ 已配置
     */
    activityCancel: 'uSGA1DJy0Z9fNYdCQdnFovXMZ_94JB4b9HN3CQNqMEA'
  },

  /**
   * 订阅消息模板字段映射（发送时按此构造 data）
   *
   * 每个模板的字段名以微信公众平台「订阅消息 → 我的模板 → 详情」里
   * 显示的关键词为准（如 thing1 / name1 / time3 / date2 / character_string4）。
   * 字段名不匹配会报错 47003（argument invalid）。
   *
   * 三个值按顺序对应：第1个=标题/主题，第2个=内容/昵称，第3个=时间
   *
   * 字段类型字符限制：thing≤20 字符，name≤10 字符，超出自动截断
   * （在 sendSubscribeMessage 云函数里统一处理）
   */
  subscribeTemplateFields: {
    // 评论通知：帖子标题 / 评论内容 / 评论时间
    comment: ['thing1', 'thing2', 'time3'],
    // 点赞通知：点赞人昵称 / 被赞内容 / 点赞时间
    // ⚠️ 已知该模板第1个字段是 name1（47003 报错确认），语义为点赞人；
    //    其余字段名待核对公众平台「我的模板 → 详情」后修正
    like: ['name1', 'thing2', 'time3'],
    // 评论回复通知：帖子标题 / 回复内容 / 回复时间
    commentReply: ['thing1', 'thing2', 'time3'],
    // 公告发布通知：公告标题 / 公告摘要 / 发布时间
    noticePublish: ['thing1', 'thing2', 'time3'],
    // 活动开始提醒：活动名称 / 时间地点 / 提醒时间
    activityReminder: ['thing1', 'thing2', 'time3'],
    // 活动报名通知：活动名称 / 报名人昵称 / 报名时间
    activityJoin: ['thing1', 'thing2', 'time3'],
    // 活动取消通知：活动名称 / 取消原因 / 取消时间
    activityCancel: ['thing1', 'thing2', 'time3']
  }
}