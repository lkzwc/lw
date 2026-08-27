// pages/index/index.js - 高科麓湾未来感首页
const app = getApp()
const util = require('../../utils/util')
const api = require('../../utils/api')
const weather = require('../../utils/weather')
const subscribe = require('../../utils/subscribe')

Page({
  data: {
    hasNotify: false,
    
    // 天气信息（默认值，加载后会被真实数据覆盖）
    weather: {
      icon: '🌡️',
      temp: '--',
      desc: '加载中',
      feelsLike: '--',
      humidity: '--',
      windDir: '',
      high: '--',
      low: '--'
    },
    
    // 第一行：三个一键
    row1Menus: [
      { id: 'property', name: '一键物业', icon: 'icon-wuyebaoxiu' },
      { id: 'manager', name: '一键楼管', icon: 'icon-kefu' },
      { id: 'phonebook', name: '电话本', icon: 'icon-bangzhuzhongxin' }
    ],
    
    // 第二行
    row2Menus: [
      { id: 'discuss', name: '业主议事厅', icon: 'icon-pinglun' },
      { id: 'carpool', name: '捎一段', icon: 'icon-yewujieshao-chengjipinche' },
      { id: 'news', name: '60秒知天下', icon: 'icon-xinwen' },
      { id: 'timeline', name: '小区时间线', icon: 'icon-jilu' }
    ],
    
    // 公告
    notices: [],
    
    // 技能列表
    skills: [],
    
    // 活动列表
    activities: []
  },

  onLoad: function () {
    this._loaded = false
    this.loadData()
  },

  onShow: function () {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({
        selected: 0
      })
    }
    // 注意：公告订阅囤票放在 onNoticeTap 里（requestSubscribeMessage 只能由点击触发，
    // onShow 里调用必定失败）
    // 非首次显示时刷新数据（从详情页返回时同步点赞等状态）
    if (this._loaded) {
      this.loadData()
    } else {
      this._loaded = true
    }
  },

  onPullDownRefresh: function () {
    // 下拉刷新：天气强制刷新，等全部数据返回后再停止动画
    Promise.all([
      this.loadWeather(true),
      this.loadNotices(),
      this.loadSkills(),
      this.loadActivities()
    ]).finally(() => {
      wx.stopPullDownRefresh()
    })
  },

  // 加载数据
  loadData: function () {
    this.loadWeather()
    this.loadNotices()
    this.loadSkills()
    this.loadActivities()
  },

  // 加载天气
  loadWeather: async function (forceRefresh = false) {
    try {
      const data = await weather.getWeather({ forceRefresh })
      this.setData({ weather: data })
    } catch (err) {
      console.error('加载天气失败', err)
      // 保持默认数据不变
    }
  },

  // 加载公告
  loadNotices: async function () {
    try {
      const notices = await api.notice.getList(5)
      const processedNotices = notices.map(item => ({
        ...item,
        dateStr: util.formatDate(item.createTime, 'MM-DD')
      }))
      this.setData({ notices: processedNotices })
    } catch (err) {
      console.error('加载公告失败', err)
    }
  },

  // 加载技能
  loadSkills: async function () {
    try {
      // 优先取管理员设置的首页展示技能，无则兜底取最新
      let res = await api.skill.getList({ pageSize: 6, showHome: true })
      if (!res.list || res.list.length === 0) {
        res = await api.skill.getList({ pageSize: 6 })
      }
      const config = require('../../utils/config')
      const categoryMap = {}
      config.skillCategories.forEach(c => { categoryMap[c.id] = c.name })

      const skills = res.list.map(item => ({
        ...item,
        // 取第一张图片，没有则用兜底图
        cover: (item.images && item.images.length > 0) ? item.images[0] : '',
        avatar: (item.userInfo && item.userInfo.avatarUrl) ? item.userInfo.avatarUrl : '/assets/icons/avatar.png',
        author: (item.userInfo && item.userInfo.nickName) ? item.userInfo.nickName : '邻居',
        likes: item.likeCount || 0,
        categoryLabel: categoryMap[item.category] || ''
      }))
      this.setData({ skills })
    } catch (err) {
      console.error('加载技能失败', err)
    }
  },

  // 加载活动
  loadActivities: async function () {
    try {
      const res = await api.activity.getList({ pageSize: 3 })
      const openid = app.globalData.openid || ''
      const today = util.formatDate(new Date(), 'YYYY-MM-DD')
      const activities = res.list
        // 过滤已过期/已取消的活动，不推荐上首页
        .filter(item => item.status !== 'cancelled' && (!item.date || item.date >= today))
        .map(item => ({
          ...item,
          timeStr: item.time || item.date || util.formatDate(item.createTime, 'MM-DD'),
          cover: (item.images && item.images.length > 0) ? item.images[0] : '',
          // 计算当前用户是否已报名（WXML 的"已报名"按钮态依赖该字段）
          isJoined: openid ? (item.joinedBy || []).includes(openid) : false
        }))
      this.setData({ activities })
    } catch (err) {
      console.error('加载活动失败', err)
    }
  },

  // 公告点击
  onNoticeTap: function (e) {
    const id = e.currentTarget.dataset.id

    // 囤票：用户点击公告（点击手势内），顺势请求「社区公告」订阅，
    // 管理员发新公告时才能收到推送（每会话只请求一次）
    if (app.globalData.isLoggedIn && !app.globalData._noticeSubscribed) {
      app.globalData._noticeSubscribed = true
      subscribe.requestSubscribe(['noticePublish'])
    }

    wx.navigateTo({
      url: `/pages/notice-detail/notice-detail?id=${id}`
    })
  },

  // 通知
  onNotifyTap: function () {
    wx.showModal({
      title: '消息通知',
      content: '通知功能即将上线，敬请期待',
      confirmText: '知道了',
      showCancel: false
    })
  },

  // 菜单点击
  onMenuTap: function (e) {
    const id = e.currentTarget.dataset.id

    // 一键物业：拨打物业服务电话
    if (id === 'property') {
      wx.makePhoneCall({
        phoneNumber: '02983584509',
        fail: (err) => {
          if (err.errMsg !== 'makePhoneCall:fail cancel' && err.errMsg !== 'makePhoneCall:fail user cancel') {
            util.showToast('拨打失败，请手动拨打 029-83584509')
          }
        }
      })
      return
    }

    // 一键楼管：拨打楼管服务电话
    if (id === 'manager') {
      wx.makePhoneCall({
        phoneNumber: '02983584509',
        fail: (err) => {
          if (err.errMsg !== 'makePhoneCall:fail cancel' && err.errMsg !== 'makePhoneCall:fail user cancel') {
            util.showToast('拨打失败，请手动拨打 029-83584509')
          }
        }
      })
      return
    }

    const routes = {
      'discuss': '/pages/discuss/discuss',
      'carpool': '/pages/carpool/carpool',
      'timeline': '/pages/timeline/timeline',
      'skill': '/pages/skill-wall/skill-wall',
      'phonebook': '/pages/phonebook/phonebook'
    }
    
    // 60秒知天下 → 新闻页（云函数抓取 + 原生渲染）
    if (id === 'news') {
      wx.navigateTo({
        url: '/pages/news/news'
      })
      return
    }

    const url = routes[id]
    if (url) {
      wx.navigateTo({ url })
    } else {
      util.showToast('功能开发中')
    }
  },

  // 技能更多
  onSkillMore: function () {
    wx.navigateTo({
      url: '/pages/skill-wall/skill-wall'
    })
  },

  // 技能点击
  onSkillTap: function (e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({
      url: `/pages/skill-detail/skill-detail?id=${id}`
    })
  },

  // 活动更多
  onActivityMore: function () {
    wx.navigateTo({
      url: '/pages/activity/activity'
    })
  },

  // 活动点击
  onActivityTap: function (e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({
      url: `/pages/activity-detail/activity-detail?id=${id}`
    })
  },

  onShareAppMessage: function () {
    return {
      title: '高科麓湾 - 美好社区 智慧生活',
      path: '/pages/index/index'
    }
  }
})
