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
   * 结构：{ 语义: 字段名 }。字段名以公众平台「订阅消息 → 我的模板 → 详情」
   * 的关键词为准；语义 key 供代码传值（title/content/time/name/extra1…）。
   *
   * ⚠️ 注意：字段名已按公众平台实际配置填写，但「哪个字段对应哪个含义」
   *    目前是按常见模板推测的，标注「待核对」的语义需要对照公众平台
   *    模板详情页的关键词名称确认（名称在字段名旁边，如「帖子标题 thing2」）。
   *
   * 规则：
   *   - 模板里所有字段都必须传值，缺数据的自动填「查看详情」兜底（少传报 47003）
   *   - date* 字段自动格式化 YYYY-MM-DD；time* 字段自动 HH:mm
   *   - thing≤20 字符、name≤10 字符，超出云函数自动截断
   */
  subscribeTemplateFields: {
    // 评论通知（5 个字段，含义全部待核对）
    comment: { content: 'thing2', time: 'time3', title: 'thing5', name: 'thing6', extra1: 'thing9' },
    // 点赞通知（name1=点赞人已确认；time 是 date 类型，自动发 YYYY-MM-DD）
    like: { name: 'name1', title: 'thing6', time: 'date2' },
    // 评论回复通知（4 个字段，含义待核对）
    commentReply: { title: 'thing1', content: 'thing2', extra1: 'thing3', time: 'time4' },
    // 公告发布通知（含义待核对）
    noticePublish: { title: 'thing3', content: 'thing4', time: 'time1' },
    // 活动开始提醒（5 个字段，含两个 date 类型，含义待核对）
    activityReminder: { title: 'thing1', extra1: 'date5', extra2: 'date6', extra3: 'thing8', extra4: 'thing10' },
    // 活动报名通知（含义待核对）
    activityJoin: { title: 'thing2', time: 'time12', name: 'thing13' },
    // 活动取消通知（含义待核对）
    activityCancel: { title: 'thing6', name: 'name3', content: 'thing4' }
  }
}