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
   *   - 模板字段名映射在下方 subscribeTemplateFields 里维护
   */
  subscribeTemplates: {
    // 评论通知：有人评论帖子时，通知帖子作者
    comment: 'C3yJQKzAxdAYKfwI-lrw_-mJDia3OIrlfUHVEuVReOw',

    // 点赞通知：有人点赞帖子时，通知帖子作者
    like: 'uzdDaajqvWA1sh89H3eKTHTmluk8kVAI9_q2vE_G7O4',

    // 评论回复通知：有人回复某条评论时，通知被回复的评论者
    commentReply: 'sE0wDmm-_TB0V8wpS-xGpJRoDRI85yPkKVkotZeMVWY',

    // 公告发布通知：管理员发布公告时，批量推送给所有持有票据的订阅用户
    noticePublish: 'sCv55m3CcedVMP5xlQLIkWOMeykAdCxupI1dnyWNi50',

    // 活动开始提醒：活动当天早上 8 点，由 remindActivityStart 定时云函数推送给所有报名用户
    activityReminder: 'EDz2mEuqrk8K95WNtJXngqI5_7LHv3G9wNqWk3ypG44',

    // 活动报名通知：有邻居报名活动时，通知活动发起人
    activityJoin: 'XTIzWW5eSP2e_17IBhDR1797mi5x8VjjrDEjPNQsr4g',

    // 活动取消通知：发起人取消活动时，批量通知所有已报名且持有票据的用户
    activityCancel: 'uSGA1DJy0Z9fNYdCQdnFovXMZ_94JB4b9HN3CQNqMEA'
  },

  /**
   * 订阅消息模板字段映射（发送时按此构造 data）
   *
   * 结构：{ 语义: 字段名 }，已对照公众平台模板详情页校准（2026-08-31）。
   * 语义 key 供代码传值：title 标题 / content 内容 / time 时间 / name 昵称 /
   * original 原评论 / location 地点 / startDate 开始日期 / endDate 结束日期 / extraN 兜底字段。
   *
   * 规则：
   *   - 模板里所有字段都必须传值，缺数据的自动兜底（防 47003）
   *   - date* 字段自动 YYYY-MM-DD；time* 字段自动 HH:mm（传 Date 对象即可）
   *   - thing≤20 字符、name≤10 字符，超出云函数自动截断
   */
  subscribeTemplateFields: {
    // 新评论：评论内容 thing2 / 评论时间 time3 / 评论用户 thing5 / 帖子内容 thing6 / 备注 thing9
    comment: { content: 'thing2', time: 'time3', name: 'thing5', title: 'thing6', extra1: 'thing9' },
    // 点赞：点赞用户 name1 / 被赞内容 thing6 / 点赞日期 date2
    // ⚠️ 点赞模板字段未逐项核对（公众平台清单未提供），name1 由 47003 报错确认
    like: { name: 'name1', title: 'thing6', time: 'date2' },
    // 评论回复：原评论 thing1 / 回复内容 thing2 / 回复者 thing3 / 时间 time4
    commentReply: { original: 'thing1', content: 'thing2', name: 'thing3', time: 'time4' },
    // 公告：公告标题 thing3 / 温馨提示 thing4 / 发布时间 time1
    noticePublish: { title: 'thing3', extra1: 'thing4', time: 'time1' },
    // 活动开始：活动名称 thing1 / 开始时间 date5 / 结束时间 date6 / 活动地点 thing8 / 主理人 thing10
    activityReminder: { title: 'thing1', startDate: 'date5', endDate: 'date6', location: 'thing8', name: 'thing10' },
    // 活动报名：活动名称 thing2 / 报名开始时间 time12 / 参与者 thing13
    activityJoin: { title: 'thing2', time: 'time12', name: 'thing13' },
    // 活动取消：活动名称 thing6 / 发起人 name3 / 备注 thing4
    activityCancel: { title: 'thing6', name: 'name3', content: 'thing4' }
  }
}