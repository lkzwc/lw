// pages/skill-wall/skill-wall.js
const app = getApp()
const api = require('../../utils/api')
const util = require('../../utils/util')
const image = require('../../utils/image')
const config = require('../../utils/config')

Page({
  data: {
    skills: [],
    categories: config.skillCategories,
    currentCategory: '',
    keyword: '',
    page: 1,
    hasMore: true,
    loading: true,
    loadingMore: false,
    // 编辑模式
    editMode: false,
    editId: '',
    // 发布弹窗
    showPublishDialog: false,
    title: '',
    category: '',
    description: '',
    price: '',
    phone: '',
    images: [],
    canSubmit: false,
    submitting: false
  },

  onLoad: function (options) {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })

    if (options.editId) {
      this.setData({ editMode: true, editId: options.editId })
      this.loadSkillForEdit(options.editId)
    } else {
      this.loadSkills()
    }
  },

  onShow: function () {
    // 发布弹窗打开时（如选图后返回），不触发列表刷新，避免出现双 loading
    if (this.data.showPublishDialog) return
    this.loadSkills()
  },

  onPullDownRefresh: function () {
    this.setData({ page: 1, hasMore: true })
    this.loadSkills().then(() => {
      wx.stopPullDownRefresh()
    })
  },

  onReachBottom: function () {
    if (this.data.hasMore && !this.data.loadingMore) {
      this.loadMore()
    }
  },

  // 加载技能
  loadSkills: async function () {
    this.setData({ loading: true })

    try {
      const params = {
        page: 1,
        category: this.data.currentCategory,
        keyword: this.data.keyword
      }

      const { list, hasMore, total } = await api.skill.getList(params)

      const formattedList = list.map(item => ({
        ...item,
        createTimeStr: util.formatRelativeTime(item.createTime),
        categoryName: this.getCategoryName(item.category)
      }))

      this.setData({
        skills: formattedList,
        hasMore,
        page: 1
      })
    } catch (err) {
      console.error('[loadSkills] 失败:', JSON.stringify(err), err)
      util.showToast('加载失败')
    } finally {
      this.setData({ loading: false })
    }
  },

  // 加载更多
  loadMore: async function () {
    this.setData({ loadingMore: true })

    try {
      const nextPage = this.data.page + 1
      const { list, hasMore } = await api.skill.getList({
        page: nextPage,
        category: this.data.currentCategory,
        keyword: this.data.keyword
      })

      const formattedList = list.map(item => ({
        ...item,
        createTimeStr: util.formatRelativeTime(item.createTime),
        categoryName: this.getCategoryName(item.category)
      }))

      this.setData({
        skills: [...this.data.skills, ...formattedList],
        hasMore,
        page: nextPage
      })
    } catch (err) {
      console.error('加载更多失败', err)
    } finally {
      this.setData({ loadingMore: false })
    }
  },

  // 加载技能数据用于编辑
  loadSkillForEdit: async function (editId) {
    this.setData({ loading: true })
    try {
      const skill = await api.skill.getDetail(editId)

      // 验证是否创建者
      if (skill._openid !== app.globalData.openid) {
        util.showToast('无权编辑')
        wx.navigateBack()
        return
      }

      this.setData({
        showPublishDialog: true,
        title: skill.title || '',
        category: skill.category || '',
        description: skill.description || '',
        price: skill.price || '',
        phone: skill.phone || '',
        images: skill.images || [],
        canSubmit: true,
        loading: false
      })
    } catch (err) {
      console.error('加载技能失败', err)
      this.setData({ loading: false })
      util.showToast('加载失败')
      wx.navigateBack()
    }
  },

  // 获取分类名称
  getCategoryName: function (categoryId) {
    const category = this.data.categories.find(c => c.id === categoryId)
    return category ? category.name : '其他'
  },

  // 搜索输入
  onSearchInput: function (e) {
    this.setData({ keyword: e.detail.value })
  },

  // 搜索
  onSearch: util.debounce(function () {
    this.loadSkills()
  }, 500),

  // 分类筛选
  onCategoryTap: function (e) {
    const category = e.currentTarget.dataset.category
    this.setData({ currentCategory: category, page: 1 })
    this.loadSkills()
  },

  // 点击技能
  onSkillTap: function (e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({
      url: `/pages/skill-detail/skill-detail?id=${id}`
    })
  },

  // 打开发布弹窗
  onPublishTap: function () {
    if (!util.requireLogin('发布')) return

    this.setData({
      showPublishDialog: true,
      title: '',
      category: '',
      description: '',
      price: '',
      phone: '',
      images: [],
      canSubmit: false,
      submitting: false
    })
  },

  // 关闭发布弹窗
  onClosePublishDialog: function () {
    this.setData({ showPublishDialog: false })
    if (this.data.editMode) {
      this.setData({ editMode: false, editId: '' })
      wx.navigateBack()
    }
  },

  // 技能标题输入
  onTitleInput: function (e) {
    this.setData({ title: e.detail.value }, this.checkCanSubmit)
  },

  // 选择分类
  onSelectCategory: function (e) {
    this.setData({ category: e.currentTarget.dataset.id }, this.checkCanSubmit)
  },

  // 描述输入
  onDescriptionInput: function (e) {
    this.setData({ description: e.detail.value })
  },

  // 报价输入
  onPriceInput: function (e) {
    this.setData({ price: e.detail.value })
  },

  // 电话输入
  onPhoneInput: function (e) {
    this.setData({ phone: e.detail.value }, this.checkCanSubmit)
  },

  // 检查是否可以提交
  checkCanSubmit: function () {
    const { title, category, phone } = this.data
    const canSubmit = title.trim() && category && phone.length === 11
    this.setData({ canSubmit })
  },

  // 选择图片
  onChooseImage: function () {
    wx.chooseMedia({
      count: 6 - this.data.images.length,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: async (res) => {
        const tempFiles = res.tempFiles.map(file => file.tempFilePath)
        util.showLoading('上传中...')

        try {
          const uploadPromises = tempFiles.map(path => this.uploadImage(path))
          const cloudPaths = await Promise.all(uploadPromises)

          this.setData({
            images: [...this.data.images, ...cloudPaths]
          })
        } catch (err) {
          console.error('上传图片失败', err)
          util.showToast('上传失败')
        } finally {
          util.hideLoading()
        }
      }
    })
  },

  // 上传图片（自动压缩 + hash 去重）
  uploadImage: function (tempFilePath) {
    return image.upload(tempFilePath, 'skills/')
  },

  // 预览图片
  onPreviewImage: function (e) {
    const url = e.currentTarget.dataset.url
    util.previewImage(this.data.images, url)
  },

  // 删除图片
  onDeleteImage: function (e) {
    const index = e.currentTarget.dataset.index
    const images = this.data.images.filter((_, i) => i !== index)
    this.setData({ images })
  },

  // 提交（新增/编辑）
  onSubmit: async function () {
    if (this.data.submitting) return
    if (!this.data.canSubmit) {
      const { title, category, phone } = this.data
      if (!title.trim()) {
        util.showToast('请输入技能标题')
      } else if (!category) {
        util.showToast('请选择技能分类')
      } else if (phone.length !== 11) {
        util.showToast('请输入11位手机号')
      }
      return
    }

    // 验证手机号
    const phoneReg = /^1[3-9]\d{9}$/
    if (!phoneReg.test(this.data.phone)) {
      util.showToast('请输入正确的手机号')
      return
    }

    this.setData({ submitting: true })
    const isEdit = this.data.editMode
    util.showLoading(isEdit ? '保存中...' : '发布中...')

    try {
      const skillData = {
        title: this.data.title.trim(),
        category: this.data.category,
        description: (this.data.description || '').trim(),
        price: (this.data.price || '').trim(),
        phone: this.data.phone,
        images: this.data.images || []
      }

      if (isEdit) {
        await api.skill.update(this.data.editId, skillData)
      } else {
        await api.skill.create(skillData)
      }

      util.hideLoading()
      util.showToast(isEdit ? '保存成功' : '发布成功')

      this.setData({
        showPublishDialog: false,
        editMode: false,
        editId: '',
        currentCategory: '',
        keyword: '',
        title: '',
        category: '',
        description: '',
        price: '',
        phone: '',
        images: [],
        canSubmit: false
      })

      // 刷新列表
      setTimeout(() => {
        this.loadSkills()
      }, 500)

      // 编辑模式下返回列表
      if (isEdit) {
        setTimeout(() => {
          wx.navigateBack()
        }, 300)
      }
    } catch (err) {
      console.error(isEdit ? '[编辑技能] 失败' : '[发布技能] 失败', JSON.stringify(err), err)
      util.hideLoading()
      const msg = err.errMsg || err.message || (typeof err === 'string' ? err : '操作失败，请重试')
      util.showToast(msg)
    } finally {
      this.setData({ submitting: false })
    }
  },

  onShareAppMessage: function () {
    return {
      title: '邻里圈 - 技能墙',
      path: '/pages/skill-wall/skill-wall'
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
