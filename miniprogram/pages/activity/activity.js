// pages/activity/activity.js - 活动日历
const app = getApp()
const util = require('../../utils/util')
const api = require('../../utils/api')
const image = require('../../utils/image')
const dayjs = require('dayjs')

Page({
  data: {
    weekStartDate: '',
    weekTitle: '',
    weekDays: [],
    selectedDate: '',
    selectedDateStr: '',
    activities: [],
    loading: true,

    // 发布弹窗
    showPublishDialog: false,
    submitting: false,
    canSubmit: false,
    today: '',
    publishForm: {
      title: '',
      date: '',
      location: '',
      desc: '',
      maxCount: 20,
      images: []
    }
  },

  onLoad: function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    const today = dayjs().format('YYYY-MM-DD')
    this.setData({ today })
    this.initCalendar()
  },

  onPullDownRefresh: function () {
    this.loadWeek(this.data.weekStartDate).then(() => {
      wx.stopPullDownRefresh()
    })
  },

  // 初始化日历
  initCalendar: function () {
    const now = new Date()
    const today = util.formatDate(now, 'YYYY-MM-DD')

    this.setData({
      weekStartDate: today,
      selectedDate: today,
      selectedDateStr: '今天'
    })

    this.loadWeek(today)
  },

  // 加载一周日期和活动标记
  loadWeek: async function (startDate) {
    const weekDays = this.buildWeekDays(startDate)
    const weekTitle = this.formatWeekTitle(weekDays)
    this.setData({ weekStartDate: startDate, weekTitle, weekDays })

    // 一次查询，同时用于标记和列表（分批拉全量，突破客户端单次 20 条上限）
    try {
      this._activityCache = await api.activity.getAll()
    } catch (err) {
      console.error('加载活动失败', err)
      this._activityCache = []
    }
    this.applyActivityMarkers()
    this.applyActivityList()
  },

  // 构建连续七天
  buildWeekDays: function (startDate) {
    const weekNames = ['日', '一', '二', '三', '四', '五', '六']
    const start = this.parseDate(startDate)
    const today = this.data.today || dayjs().format('YYYY-MM-DD')

    return Array.from({ length: 7 }, (_, index) => {
      const d = dayjs(start).add(index, 'day')
      const dateStr = d.format('YYYY-MM-DD')

      return {
        day: d.date(),
        weekday: weekNames[d.day()],
        date: dateStr,
        isToday: dateStr === today,
        isSelected: dateStr === this.data.selectedDate,
        hasActivity: false
      }
    })
  },

  // 格式化周标题
  formatWeekTitle: function (weekDays) {
    if (!weekDays.length) return ''

    const first = this.parseDate(weekDays[0].date)
    const last = this.parseDate(weekDays[weekDays.length - 1].date)
    const firstText = util.formatDate(first, 'MM月DD日')
    const lastText = util.formatDate(last, 'MM月DD日')
    return `${firstText} - ${lastText}`
  },

  // 上一周
  onPrevWeek: function () {
    const start = this.parseDate(this.data.weekStartDate)
    const startDate = dayjs(start).subtract(7, 'day').format('YYYY-MM-DD')
    this.setData({
      selectedDate: startDate,
      selectedDateStr: this.formatSelectedDate(startDate)
    })
    this.loadWeek(startDate)
  },

  // 下一周
  onNextWeek: function () {
    const start = this.parseDate(this.data.weekStartDate)
    const startDate = dayjs(start).add(7, 'day').format('YYYY-MM-DD')
    this.setData({
      selectedDate: startDate,
      selectedDateStr: this.formatSelectedDate(startDate)
    })
    this.loadWeek(startDate)
  },

  // 选择日期
  onDayTap: function (e) {
    const date = e.currentTarget.dataset.date

    // 更新选中状态
    const weekDays = this.data.weekDays.map(d => ({
      ...d,
      isSelected: d.date === date
    }))

    this.setData({
      selectedDate: date,
      selectedDateStr: this.formatSelectedDate(date),
      weekDays
    })

    this.loadActivities()
  },

  // 选中日期标题
  formatSelectedDate: function (date) {
    return date === this.data.today ? '今天' : util.formatDate(this.parseDate(date), 'MM月DD日')
  },

  // 避免不同机型对 YYYY-MM-DD 解析不一致
  parseDate: function (date) {
    if (date instanceof Date) return new Date(date)
    const [year, month, day] = date.split('-').map(Number)
    return new Date(year, month - 1, day)
  },

  // 用缓存数据标记活动日期
  applyActivityMarkers: function () {
    const dates = this.data.weekDays.map(item => item.date)
    const activityDateSet = {}
    (this._activityCache || []).forEach(item => {
      if (dates.includes(item.date)) {
        activityDateSet[item.date] = true
      }
    })
    this.setData({
      weekDays: this.data.weekDays.map(item => ({
        ...item,
        hasActivity: !!activityDateSet[item.date]
      }))
    })
  },

  // 用缓存数据过滤当日活动
  applyActivityList: function () {
    const list = this._activityCache || []
    const activities = list.filter(item => item.date === this.data.selectedDate)
    this.setData({ activities: this.formatActivities(activities), loading: false })
  },

  // 加载活动列表
  loadActivities: async function () {
    this.setData({ loading: true })
    if (this._activityCache) {
      this.applyActivityList()
      return
    }
    // fallback for direct calls without cache
    try {
      this._activityCache = await api.activity.getAll()
      this.applyActivityList()
    } catch (err) {
      console.error('加载活动失败', err)
    } finally {
      this.setData({ loading: false })
    }
  },

  // 格式化活动展示字段
  formatActivities: function (activities) {
    const today = this.data.today || dayjs().format('YYYY-MM-DD')

    return activities.map(item => {
      // 已取消优先：DB 里的取消状态不能被日期重算覆盖
      let status, statusLabel
      if (item.status === 'cancelled') {
        status = 'cancelled'
        statusLabel = '已取消'
      } else if (item.date === today) {
        status = 'ongoing'
        statusLabel = '进行中'
      } else if (item.date < today) {
        status = 'ended'
        statusLabel = '已结束'
      } else {
        status = 'upcoming'
        statusLabel = '未开始'
      }

      return {
        ...item,
        status,
        statusLabel,
        time: item.time || item.date || '',
        joinCount: item.joinCount || 0,
        joinAvatars: item.joinAvatars || [],
        cover: (item.images && item.images.length > 0) ? item.images[0] : ''
      }
    })
  },

  // 点击活动
  onActivityTap: function (e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({
      url: `/pages/activity-detail/activity-detail?id=${id}`
    })
  },

  // 报名活动
  onJoinTap: function (e) {
    const id = e.currentTarget.dataset.id
    const isJoined = e.currentTarget.dataset.joined

    if (isJoined) {
      wx.showModal({
        title: '取消报名',
        content: '确定要取消报名吗？',
        success: (res) => {
          if (res.confirm) {
            this.updateJoinStatus(id, false)
          }
        }
      })
    } else {
      // 检查登录
      if (!util.requireLogin('报名活动')) return

      this.updateJoinStatus(id, true)
    }
  },

  // 更新报名状态
  updateJoinStatus: async function (id, isJoined) {
    const openid = app.globalData.openid

    // 乐观更新
    const activities = this.data.activities.map(a => {
      if (a._id === id) {
        return {
          ...a,
          isJoined,
          joinCount: isJoined ? a.joinCount + 1 : Math.max(0, a.joinCount - 1)
        }
      }
      return a
    })

    this.setData({ activities })
    util.showToast(isJoined ? '报名成功' : '已取消报名')

    try {
      if (isJoined) {
        await api.activity.join(id, openid)
      } else {
        await api.activity.cancelJoin(id, openid)
      }
    } catch (err) {
      console.error('报名操作失败', err)
      util.showToast('操作失败，请重试')
      // 回滚
      const rollback = this.data.activities.map(a => {
        if (a._id === id) {
          return {
            ...a,
            isJoined: !isJoined,
            joinCount: isJoined ? Math.max(0, a.joinCount - 1) : a.joinCount + 1
          }
        }
        return a
      })
      this.setData({ activities: rollback })
    }
  },

  // 打开发布弹窗
  onPublishTap: function () {
    if (!util.requireLogin('发起活动')) return

    this.setData({ showPublishDialog: true })
  },

  // 关闭发布弹窗
  onClosePublishDialog: function () {
    this.setData({ showPublishDialog: false })
  },

  // 检查是否可以提交
  checkCanSubmit: function () {
    const { publishForm } = this.data
    const canSubmit = publishForm.title.trim() &&
                      publishForm.date &&
                      publishForm.location.trim()
    this.setData({ canSubmit })
  },

  // 输入标题
  onTitleInput: function (e) {
    this.setData({ 'publishForm.title': e.detail.value }, this.checkCanSubmit)
  },

  // 选择日期
  onDateChange: function (e) {
    this.setData({ 'publishForm.date': e.detail.value }, this.checkCanSubmit)
  },

  // 输入地点
  onLocationInput: function (e) {
    this.setData({ 'publishForm.location': e.detail.value }, this.checkCanSubmit)
  },

  // 输入描述
  onDescInput: function (e) {
    this.setData({ 'publishForm.desc': e.detail.value })
  },

  // 减少人数
  onCountMinus: function () {
    const count = this.data.publishForm.maxCount
    if (count > 5) {
      this.setData({ 'publishForm.maxCount': count - 5 })
    }
  },

  // 增加人数
  onCountPlus: function () {
    const count = this.data.publishForm.maxCount
    if (count < 100) {
      this.setData({ 'publishForm.maxCount': count + 5 })
    }
  },

  // 选择图片（最多3张）
  onChooseImage: function () {
    const count = 3 - this.data.publishForm.images.length
    if (count <= 0) {
      util.showToast('最多上传3张图片')
      return
    }

    wx.chooseMedia({
      count: count,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFiles = res.tempFiles.map(file => file.tempFilePath)
        this.setData({
          'publishForm.images': [...this.data.publishForm.images, ...tempFiles]
        })
      }
    })
  },

  // 删除图片
  onDeleteImage: function (e) {
    const index = e.currentTarget.dataset.index
    const images = this.data.publishForm.images.filter((_, i) => i !== index)
    this.setData({ 'publishForm.images': images })
  },

  // 提交发布
  onSubmit: async function () {
    if (!this.data.canSubmit || this.data.submitting) return

    this.setData({ submitting: true })

    try {
      const { publishForm } = this.data

      // 内容安全检测
      const activityText = publishForm.title.trim() + ' ' + publishForm.desc.trim()
      const safe = await util.checkContentSecurity(activityText)
      if (!safe) {
        util.showToast('内容包含敏感信息，请修改后重试')
        return
      }

      const userPhase = app.globalData.userInfo?.phase
      const userBuilding = app.globalData.userInfo?.building

      // 上传图片到云存储（自动压缩 + hash 去重）
      const uploadedImages = await image.uploadMultiple(publishForm.images, 'activities/')

      await api.activity.create({
        title: publishForm.title.trim(),
        date: publishForm.date,
        time: publishForm.date,
        location: publishForm.location.trim(),
        desc: publishForm.desc.trim(),
        maxCount: publishForm.maxCount,
        images: uploadedImages,
        joinCount: 0,
        joinAvatars: [],
        joinedBy: [],
        status: 'upcoming',
        statusLabel: '未开始'
      })

      util.showToast('发布成功')
      const selected = this.parseDate(publishForm.date)
      const weekStartDate = util.formatDate(selected, 'YYYY-MM-DD')
      this.setData({
        showPublishDialog: false,
        canSubmit: false,
        weekStartDate,
        selectedDate: publishForm.date,
        selectedDateStr: this.formatSelectedDate(publishForm.date),
        publishForm: {
          title: '',
          date: '',
          location: '',
          desc: '',
          maxCount: 20,
          images: []
        }
      })
      this.loadWeek(weekStartDate)
    } catch (err) {
      console.error('发布失败', err)
      util.showToast(err.errMsg || err.message || '发布失败')
    } finally {
      this.setData({ submitting: false })
    }
  },

  onShareAppMessage: function () {
    return {
      title: '活动日历 - 社区活动，邻里同乐',
      path: '/pages/activity/activity'
    }
  },

  // 返回上一页
  onBackTap: function () {
    wx.navigateBack({
      delta: 1,
      fail: () => {
        wx.switchTab({ url: '/pages/index/index' })
      }
    })
  }
})
