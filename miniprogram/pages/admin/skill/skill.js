// pages/admin/skill/skill.js
const app = getApp()
const api = require('../../../utils/api')
const util = require('../../../utils/util')
const sysLog = require('../../../utils/systemLog')
const config = require('../../../utils/config')

// 与用户端技能墙共用同一套分类体系（id 存储，name 展示）
const SKILL_CATEGORIES = config.skillCategories
const CATEGORY_NAME_MAP = SKILL_CATEGORIES.reduce((m, c) => { m[c.id] = c.name; return m }, {})

Page({
  data: {
    statusBarHeight: 20,
    skills: [],
    totalCount: 0,
    homeCount: 0,
    loading: true,
    showDialog: false,
    editId: '',
    slideButtons: [
      { text: '首页', type: 'default', className: 'slide-btn-home' },
      { text: '删除', type: 'warn', className: 'slide-btn-delete' }
    ],
    categories: SKILL_CATEGORIES.map(c => c.name),
    categoryIndex: 0,
    formData: {
      title: '',
      category: '',
      categoryName: '',
      price: '',
      unit: '次',
      description: '',
      phone: '',
      showHome: false
    }
  },

  onLoad: async function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    if (!await util.requireAdmin()) return
    this.loadSkills()
  },

  onPullDownRefresh: function () {
    this.loadSkills().then(() => {
      wx.stopPullDownRefresh()
    })
  },

  // 加载技能列表
  loadSkills: async function () {
    this.setData({ loading: true })
    
    try {
      const list = await api.skill.getAll()
      const total = list.length
      
      // 格式化数据
      const formattedList = list.map(item => ({
        ...item,
        categoryName: CATEGORY_NAME_MAP[item.category] || item.category || '其他',
        createTimeStr: util.formatRelativeTime(item.createTime)
      }))
      
      // 计算首页展示数量
      const homeCount = list.filter(item => item.showHome).length
      
      this.setData({
        skills: formattedList,
        totalCount: total,
        homeCount,
        loading: false
      })
    } catch (err) {
      console.error('加载技能失败', err)
      this.setData({ loading: false })
    }
  },

  // 切换首页展示
  onToggleHome: async function (e) {
    const id = e.currentTarget.dataset.id
    const skill = this.data.skills.find(item => item._id === id)
    
    if (skill) {
      try {
        const newShowHome = !skill.showHome
        await api.admin.call('updateSkill', { skillId: id, data: { showHome: newShowHome } })

        // 更新本地数据
        const skills = this.data.skills.map(item => {
          if (item._id === id) {
            return { ...item, showHome: newShowHome }
          }
          return item
        })
        
        const homeCount = skills.filter(item => item.showHome).length
        
        this.setData({ skills, homeCount })
        util.showToast(newShowHome ? '已设为首页展示' : '已取消首页展示')
        sysLog.log({ action: 'toggle', target: 'skills', summary: (newShowHome ? '设置' : '取消') + '技能「' + skill.title + '」首页展示' })
      } catch (err) {
        console.error('更新失败', err)
        util.showToast('操作失败')
      }
    }
  },

  // 编辑技能
  onEditSkill: function (e) {
    const id = e.currentTarget.dataset.id
    const skill = this.data.skills.find(item => item._id === id)
    
    if (skill) {
      // 按 id 匹配；兼容存量中文名数据
      let categoryIndex = SKILL_CATEGORIES.findIndex(c => c.id === skill.category)
      if (categoryIndex < 0) {
        categoryIndex = SKILL_CATEGORIES.findIndex(c => c.name === skill.category)
      }
      const matched = categoryIndex >= 0 ? SKILL_CATEGORIES[categoryIndex] : null

      this.setData({
        showDialog: true,
        editId: id,
        categoryIndex: categoryIndex >= 0 ? categoryIndex : 0,
        formData: {
          title: skill.title,
          category: matched ? matched.id : (skill.category || ''),
          categoryName: matched ? matched.name : (skill.category || ''),
          price: skill.price,
          unit: skill.unit || '次',
          description: skill.description || '',
          phone: skill.phone || '',
          showHome: skill.showHome || false
        }
      })
    }
  },

  // 左滑操作：btnIdx 0=首页/取消首页  1=删除
  onSlideButtonTap: function (e) {
    const { index, id } = e.currentTarget.dataset
    const btnIdx = e.detail && e.detail.index !== undefined ? e.detail.index : 0

    if (btnIdx === 0) {
      // 切换首页展示
      this._toggleHome(id, index)
    } else if (btnIdx === 1) {
      // 删除
      this._deleteSkill(id, index)
    }
  },

  // 切换首页展示
  _toggleHome: async function (id, index) {
    const skill = this.data.skills[index]
    if (!skill) return

    const newShowHome = !skill.showHome
    try {
      await api.admin.call('updateSkill', { skillId: id, data: { showHome: newShowHome } })
      const skills = this.data.skills.map((item, i) => {
        if (i === index) return { ...item, showHome: newShowHome }
        return item
      })
      const homeCount = skills.filter(item => item.showHome).length
      this.setData({ skills, homeCount })
      util.showToast(newShowHome ? '已设为首页展示' : '已取消首页展示')
      sysLog.log({ action: 'toggle', target: 'skills', summary: (newShowHome ? '设置' : '取消') + '技能「' + skill.title + '」首页展示' })
    } catch (err) {
      console.error('切换首页展示失败', err)
      util.showToast('操作失败')
    }
  },

  // 删除技能
  _deleteSkill: function (id, index) {
    wx.showModal({
      title: '确认删除',
      content: '删除后无法恢复，确定要删除这条技能吗？',
      confirmColor: '#FF4D4F',
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '删除中...' })
          try {
            await api.admin.call('deleteSkill', { skillId: id })
            wx.hideLoading()
            util.showToast('删除成功')
            sysLog.log({ action: 'delete', target: 'skills', summary: '删除技能「' + (this.data.skills.find(s => s._id === id) || {}).title + '」' })
            const skills = this.data.skills.filter(item => item._id !== id)
            const homeCount = skills.filter(item => item.showHome).length
            this.setData({ skills, totalCount: skills.length, homeCount })
          } catch (err) {
            wx.hideLoading()
            console.error('删除失败', err)
            util.showToast('删除失败')
          }
        }
      }
    })
  },

  // 关闭弹窗
  onCloseDialog: function () {
    this.setData({ showDialog: false })
  },

  // 输入标题
  onTitleInput: function (e) {
    this.setData({ 'formData.title': e.detail.value })
  },

  // 选择分类
  onCategoryChange: function (e) {
    const index = e.detail.value
    this.setData({
      categoryIndex: index,
      'formData.category': SKILL_CATEGORIES[index].id,
      'formData.categoryName': SKILL_CATEGORIES[index].name
    })
  },

  // 输入价格
  onPriceInput: function (e) {
    this.setData({ 'formData.price': e.detail.value })
  },

  // 输入单位
  onUnitInput: function (e) {
    this.setData({ 'formData.unit': e.detail.value })
  },

  // 输入描述
  onDescInput: function (e) {
    this.setData({ 'formData.description': e.detail.value })
  },

  // 输入电话
  onPhoneInput: function (e) {
    this.setData({ 'formData.phone': e.detail.value })
  },

  // 切换首页展示
  onShowHomeChange: function (e) {
    this.setData({ 'formData.showHome': e.detail.value })
  },

  // 保存技能
  onSaveSkill: async function () {
    const { title, category, price, unit, description, phone, showHome } = this.data.formData
    
    if (!title.trim()) {
      util.showToast('请输入标题')
      return
    }
    
    if (!category) {
      util.showToast('请选择分类')
      return
    }
    
    if (!price) {
      util.showToast('请输入价格')
      return
    }
    
    util.showLoading('保存中...')
    
    try {
      const data = {
        title: title.trim(),
        category,
        price: parseFloat(price),
        unit: unit || '次',
        description: description.trim(),
        phone: phone.trim(),
        showHome
      }
      
      await api.admin.call('updateSkill', { skillId: this.data.editId, data })

      util.hideLoading()
      util.showToast('保存成功')
      sysLog.log({ action: 'update', target: 'skills', summary: '编辑技能「' + title.trim() + '」' })
      this.onCloseDialog()
      this.loadSkills()
    } catch (err) {
      console.error('保存失败', err)
      util.hideLoading()
      util.showToast('保存失败')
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
