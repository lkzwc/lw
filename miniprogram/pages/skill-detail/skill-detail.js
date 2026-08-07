// pages/skill-detail/skill-detail.js
const app = getApp()
const api = require('../../utils/api')
const util = require('../../utils/util')
const config = require('../../utils/config')
const image = require('../../utils/image')

Page({
  data: {
    statusBarHeight: 20,
    skillId: '',
    skill: null,
    categoryIcon: 'icon-pingjia',
    loading: true,
    isLiked: false,
    liking: false,
    isCreator: false,
    // 编辑弹窗（复用 mp-half-screen-dialog）
    showEditDialog: false,
    editTitle: '',
    editCategory: '',
    editDescription: '',
    editPrice: '',
    editPhone: '',
    editImages: [],
    editCanSubmit: false,
    editSubmitting: false,
    categories: config.skillCategories
  },

  onLoad: function (options) {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })

    if (options.id) {
      this.setData({ skillId: options.id })
      this.loadSkillDetail(options.id)
    }
  },

  // 加载技能详情
  loadSkillDetail: async function (id) {
    try {
      const skill = await api.skill.getDetail(id)

      // 已删除的内容不再展示，直接退出详情页
      if (!skill || (skill.status && skill.status !== 'active')) {
        util.showToast('内容已删除')
        setTimeout(() => {
          wx.navigateBack({
            delta: 1,
            fail: () => {
              wx.switchTab({ url: '/pages/index/index' })
            }
          })
        }, 800)
        return
      }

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
    const skill = this.data.skill
    if (!skill) return

    this.setData({
      showEditDialog: true,
      editTitle: skill.title || '',
      editCategory: skill.category || '',
      editDescription: skill.description || '',
      editPrice: skill.price || '',
      editPhone: skill.phone || '',
      editImages: skill.images || [],
      editCanSubmit: true,
      editSubmitting: false
    })
  },

  onCloseEditDialog: function () {
    this.setData({ showEditDialog: false })
  },

  onEditTitleInput: function (e) {
    this.setData({ editTitle: e.detail.value }, this._checkEditCanSubmit)
  },

  onSelectEditCategory: function (e) {
    this.setData({ editCategory: e.currentTarget.dataset.id }, this._checkEditCanSubmit)
  },

  onEditDescInput: function (e) {
    this.setData({ editDescription: e.detail.value })
  },

  onEditPriceInput: function (e) {
    this.setData({ editPrice: e.detail.value })
  },

  onEditPhoneInput: function (e) {
    this.setData({ editPhone: e.detail.value }, this._checkEditCanSubmit)
  },

  _checkEditCanSubmit: function () {
    const { editTitle, editCategory, editPhone } = this.data
    this.setData({ editCanSubmit: editTitle.trim() && editCategory && editPhone.length === 11 })
  },

  onEditChooseImage: function () {
    const currentCount = this.data.editImages.length
    wx.chooseMedia({
      count: 6 - currentCount,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: async (res) => {
        const tempFiles = res.tempFiles.map(f => f.tempFilePath)
        util.showLoading('上传中...')
        try {
          const cloudPaths = await Promise.all(tempFiles.map(p => image.upload(p, 'skills/')))
          this.setData({ editImages: [...this.data.editImages, ...cloudPaths] })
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
    const images = this.data.editImages.filter((_, i) => i !== idx)
    this.setData({ editImages: images })
  },

  onEditPreviewImage: function (e) {
    util.previewImage(this.data.editImages, e.currentTarget.dataset.url)
  },

  onEditSubmit: async function () {
    if (this.data.editSubmitting) return
    const { editTitle, editCategory, editPhone, editDescription, editPrice } = this.data
    if (!editTitle.trim()) { util.showToast('请输入标题'); return }
    if (!editCategory) { util.showToast('请选择分类'); return }
    if (editPhone.length !== 11) { util.showToast('请输入11位手机号'); return }

    const phoneReg = /^1[3-9]\d{9}$/
    if (!phoneReg.test(editPhone)) { util.showToast('请输入正确的手机号'); return }

    this.setData({ editSubmitting: true })
    util.showLoading('保存中...')

    try {
      await api.skill.update(this.data.skillId, {
        title: editTitle.trim(),
        category: editCategory,
        description: (editDescription || '').trim(),
        price: (editPrice || '').trim(),
        phone: editPhone,
        images: this.data.editImages || []
      })

      util.hideLoading()
      util.showToast('保存成功')
      this.setData({ showEditDialog: false })
      this.loadSkillDetail(this.data.skillId)
    } catch (err) {
      util.hideLoading()
      console.error('保存技能失败', err)
      util.showToast('保存失败')
    } finally {
      this.setData({ editSubmitting: false })
    }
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
