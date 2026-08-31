// pages/activity-detail/activity-detail.js
const app = getApp()
const util = require('../../utils/util')
const config = require('../../utils/config')
const subscribe = require('../../utils/subscribe') // 订阅消息囤票模块
const { buildTemplateData } = require('../../utils/templateData')
const dayjs = require('dayjs')
const api = require('../../utils/api')
const image = require('../../utils/image')
const systemLog = require('../../utils/systemLog')

Page({
  data: {
    statusBarHeight: 20,
    id: '',
    activity: null,
    loading: true,
    isCreator: false,
    // 编辑弹窗
    showEditDialog: false,
    editForm: {
      title: '',
      date: '',
      location: '',
      desc: '',
      maxCount: 20,
      images: []
    },
    submitting: false
  },

  onLoad: function (options) {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })

    const id = options.id
    if (id) {
      this.setData({ id })
      this.loadDetail(id)
    } else {
      util.showToast('缺少活动ID')
      wx.navigateBack()
    }
  },

  // 加载详情
  loadDetail: async function (id) {
    this.setData({ loading: true })
    
    try {
      const data = await api.activity.getDetail(id)
      const openid = app.globalData.openid || ''
      
      // 根据活动日期自动判断状态（已取消优先）
      const today = dayjs().format('YYYY-MM-DD')
      let status
      if (data.status === 'cancelled') {
        status = 'cancelled'
      } else if (data.date === today) {
        status = 'ongoing'
      } else if (data.date < today) {
        status = 'ended'
      } else {
        status = 'upcoming'
      }
      
      const activity = {
        ...data,
        status,
        timeStr: data.time || data.date || '',
        isJoined: (data.joinedBy || data.joinedUsers || []).includes(openid)
      }
      
      this.setData({
        activity,
        loading: false,
        isCreator: data._openid === openid
      })
    } catch (err) {
      console.error('加载失败', err)
      util.showToast('加载失败')
      wx.navigateBack()
    }
  },

  // 报名/取消报名
  onJoinTap: async function () {
    // 登录 + 封禁检查（requireLogin 内含封禁拦截）
    if (!util.requireLogin('报名活动')) return

    // 防连点：进行中直接忽略
    if (this.data.joining) return

    const activity = this.data.activity
    const isJoined = activity.isJoined
    const openid = app.globalData.openid

    // 囤票：requestSubscribeMessage 必须由点击动作直接触发（await 之后手势失效），
    // 报名场景在点击时同步请求；报名者囤「活动提醒+活动取消」票
    if (!isJoined) {
      subscribe.requestSubscribe(['activityReminder', 'activityCancel'])
    }

    this.setData({ joining: true })

    try {
      if (isJoined) {
        const ok = await api.activity.cancelJoin(activity._id, openid)
        if (!ok) {
          util.showToast('您还没有报名')
          this.setData({ 'activity.isJoined': false })
          return
        }

        this.setData({
          'activity.isJoined': false,
          'activity.joinCount': Math.max(0, (activity.joinCount || 0) - 1)
        })
        util.showToast('已取消报名')
      } else {
        const ok = await api.activity.join(activity._id, openid)
        if (!ok) {
          util.showToast('您已报名过了')
          this.setData({ 'activity.isJoined': true })
          return
        }

        this.setData({
          'activity.isJoined': true,
          'activity.joinCount': (activity.joinCount || 0) + 1
        })
        util.showToast('报名成功')

        // 通知活动发起人（fire-and-forget）
        const userInfo = app.globalData.userInfo || {}
        subscribe.sendActivityJoinNotification({
          creatorOpenid: activity._openid,
          activityId: activity._id,
          activityTitle: activity.title,
          joinerName: userInfo.nickName || '邻居'
        })
      }
    } catch (err) {
      console.error('操作失败', err)
      util.showToast(err.message || '操作失败，请重试')
    } finally {
      this.setData({ joining: false })
    }
  },

  // 预览图片
  onImageTap: function (e) {
    const { images, current } = e.currentTarget.dataset
    wx.previewImage({
      current,
      urls: images
    })
  },

  // ========== 编辑/取消活动 ==========

  onEditTap: function () {
    const activity = this.data.activity
    if (!activity) return

    this.setData({
      showEditDialog: true,
      editForm: {
        title: activity.title || '',
        date: activity.date || '',
        location: activity.location || '',
        desc: activity.desc || '',
        maxCount: activity.maxCount || 20,
        images: activity.images || []
      }
    })
  },

  onCloseEditDialog: function () {
    this.setData({ showEditDialog: false })
  },

  onEditTitleInput: function (e) {
    this.setData({ 'editForm.title': e.detail.value })
  },

  onEditDateChange: function (e) {
    this.setData({ 'editForm.date': e.detail.value, 'editForm.time': e.detail.value })
  },

  onEditLocationInput: function (e) {
    this.setData({ 'editForm.location': e.detail.value })
  },

  onEditDescInput: function (e) {
    this.setData({ 'editForm.desc': e.detail.value })
  },

  onEditMaxCountInput: function (e) {
    this.setData({ 'editForm.maxCount': parseInt(e.detail.value) || 20 })
  },

  onEditChooseImage: function () {
    const currentCount = this.data.editForm.images.length
    wx.chooseMedia({
      count: 6 - currentCount,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: async (res) => {
        const tempFiles = res.tempFiles.map(f => f.tempFilePath)
        util.showLoading('上传中...')
        try {
          const cloudPaths = await Promise.all(tempFiles.map(p => image.upload(p, 'activities/')))
          this.setData({ 'editForm.images': [...this.data.editForm.images, ...cloudPaths] })
        } catch (err) {
          util.showToast('上传失败')
        } finally {
          util.hideLoading()
        }
      }
    })
  },

  onEditDeleteImage: function (e) {
    const idx = e.currentTarget.dataset.index
    const images = this.data.editForm.images.filter((_, i) => i !== idx)
    this.setData({ 'editForm.images': images })
  },

  onEditPreviewImage: function (e) {
    const url = e.currentTarget.dataset.url
    util.previewImage(this.data.editForm.images, url)
  },

  onSaveActivity: async function () {
    if (this.data.submitting) return
    const { title, date } = this.data.editForm
    if (!title.trim()) { util.showToast('请输入活动标题'); return }
    if (!date) { util.showToast('请选择活动日期'); return }

    // 内容安全检测（与发布时保持一致）
    const contentSafe = await util.checkContentSecurity(
      title.trim() + ' ' + (this.data.editForm.desc || '').trim() + ' ' + (this.data.editForm.location || '').trim()
    )
    if (!contentSafe) {
      util.showToast('内容包含敏感信息，请修改后重试')
      return
    }

    this.setData({ submitting: true })
    util.showLoading('保存中...')

    try {
      const updateData = { ...this.data.editForm, time: this.data.editForm.date }
      await api.activity.update(this.data.id, updateData)
      util.hideLoading()
      util.showToast('保存成功')
      this.setData({ showEditDialog: false })
      this.loadDetail(this.data.id)
    } catch (err) {
      util.hideLoading()
      console.error('保存活动失败', err)
      util.showToast('保存失败')
    } finally {
      this.setData({ submitting: false })
    }
  },

  onCancelActivity: function () {
    wx.showModal({
      title: '取消活动',
      content: '确定要取消这个活动吗？取消后已报名的邻居将收到通知。',
      confirmText: '确认取消',
      confirmColor: '#FF4D4F',
      success: async (res) => {
        if (res.confirm) {
          try {
            wx.showLoading({ title: '处理中...' })

            // 先获取报名用户列表（用于后续通知）
            const joinedUsers = await api.activity.getJoinedUsers(this.data.id)

            // 取消活动
            await api.activity.cancel(this.data.id)

            // 通知已报名用户（fire-and-forget）
            const cancelTemplateId = config.subscribeTemplates.activityCancel
            if (cancelTemplateId && joinedUsers.length > 0) {
              const activity = this.data.activity || {}
              wx.cloud.callFunction({
                name: 'notifyActivityUsers',
                data: {
                  activityId: this.data.id,
                  templateId: cancelTemplateId,
                  // 活动取消模板：活动名称 thing6 / 发起人 name3 / 备注 thing4
                  data: buildTemplateData('activityCancel', {
                    title: activity.title || '活动',
                    name: (app.globalData.userInfo || {}).nickName || '发起人',
                    content: '活动已取消，请知悉'
                  }),
                  page: `/pages/activity-detail/activity-detail?id=${this.data.id}`
                }
              }).then(r => {
                const result = r.result || {}
                systemLog.log({
                  action: 'publish',
                  target: 'activities',
                  summary: `取消活动「${activity.title}」，通知 ${result.sent || 0}/${joinedUsers.length} 位报名用户`,
                  extra: { type: 'cancel_notify', activityId: this.data.id, sent: result.sent, failed: result.failed }
                })
              }).catch(err => {
                console.warn('取消活动通知发送失败', err)
              })
            }

            systemLog.log({
              action: 'update',
              target: 'activities',
              summary: `取消活动「${(this.data.activity || {}).title || ''}」`
            })

            wx.hideLoading()
            util.showToast('活动已取消')
            this.loadDetail(this.data.id)
          } catch (err) {
            wx.hideLoading()
            console.error('取消活动失败', err)
            util.showToast('取消失败')
          }
        }
      }
    })
  },

  onShareAppMessage: function () {
    const activity = this.data.activity
    return {
      title: activity ? activity.title : '邻里圈活动',
      path: `/pages/activity-detail/activity-detail?id=${this.data.id}`,
      imageUrl: activity ? (activity.images && activity.images.length > 0 ? activity.images[0] : '') : ''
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
