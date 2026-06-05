// pages/skill-detail/skill-detail.js
const app = getApp()
const api = require('../../utils/api')
const util = require('../../utils/util')
const config = require('../../utils/config')

Page({
  data: {
    statusBarHeight: 20,
    skillId: '',
    skill: null,
    categoryIcon: 'icon-pingjia',
    loading: true,
    isLiked: false,
    liking: false,
    isCreator: false
  },

  onLoad: function (options) {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })

    if (options.id) {
      this.setData({ skillId: options.id })
      this.loadSkillDetail(options.id)
    }
  },

  onShow: function () {
    // 从编辑页返回时刷新
    if (this.data.skillId && this.data.skill) {
      this.loadSkillDetail(this.data.skillId)
    }
  },

  // 加载技能详情
  loadSkillDetail: async function (id) {
    try {
      const skill = await api.skill.getDetail(id)
      
      // 格式化时间
      skill.createTimeStr = util.formatTime(skill.createTime)
      
      // 获取分类信息
      const cat = config.skillCategories.find(c => c.id === skill.category)
      const categoryIcon = cat ? cat.iconClass : 'icon-pingjia'
      const categoryName = cat ? cat.name : '技能服务'

      // 检查是否已点赞（直接从 likedBy 数组判断）
      const isLiked = app.globalData.isLoggedIn && app.globalData.openid
        ? api.skill.checkLiked(skill, app.globalData.openid)
        : false
      
      this.setData({ skill, categoryIcon, categoryName, isLiked, loading: false, isCreator: skill._openid === (app.globalData.openid || '') })
      
      // 增加浏览量
      this.incrementViewCount(id)
    } catch (err) {
      console.error('加载技能详情失败', err)
      util.showToast('加载失败')
      this.setData({ loading: false })
    }
  },

  // 增加浏览量
  incrementViewCount: async function (id) {
    try {
      await api.skill.addView(id)
    } catch (err) {
      console.error('增加浏览量失败', err)
    }
  },

  // 点赞
  onLike: async function () {
    if (!util.requireLogin('点赞')) return

    if (this.data.liking) return
    this.setData({ liking: true })

    const { isLiked, skill } = this.data
    const newIsLiked = !isLiked
    const newLikeCount = Math.max(0, (skill.likeCount || 0) + (newIsLiked ? 1 : -1))

    // 乐观更新
    this.setData({
      isLiked: newIsLiked,
      'skill.likeCount': newLikeCount
    })

    try {
      // 使用服务端返回的真实状态同步
      const result = await api.skill.like(this.data.skillId, app.globalData.openid)
      this.setData({
        isLiked: result.isLiked,
        'skill.likeCount': result.likeCount
      })
    } catch (err) {
      // 失败回滚
      console.error('点赞失败', err)
      this.setData({ isLiked, 'skill.likeCount': skill.likeCount })
      util.showToast('操作失败')
    } finally {
      this.setData({ liking: false })
    }
  },

  // 预览图片
  onPreviewImage: function (e) {
    const url = e.currentTarget.dataset.url
    const urls = e.currentTarget.dataset.urls
    util.previewImage(urls, url)
  },

  // 拨打电话
  onCallPhone: function () {
    const phone = this.data.skill?.phone
    if (!phone) {
      util.showToast('暂无联系电话')
      return
    }

    wx.makePhoneCall({
      phoneNumber: phone,
      fail: (err) => {
        if (err.errMsg.indexOf('cancel') === -1) {
          util.showToast('拨打失败')
        }
      }
    })
  },

  // ========== 编辑技能 ==========

  onEditTap: function () {
    wx.navigateTo({
      url: `/pages/skill-wall/skill-wall?editId=${this.data.skillId}`
    })
  },

  // 分享
  onShareAppMessage: function () {
    const skill = this.data.skill
    return {
      title: skill ? `${skill.title} - ${skill.price}` : '邻里圈技能墙',
      path: `/pages/skill-detail/skill-detail?id=${this.data.skillId}`,
      imageUrl: skill && skill.images && skill.images.length > 0 ? skill.images[0] : ''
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