const app = getApp()
const api = require('../../utils/api')
const util = require('../../utils/util')

Page({
  data: {
    statusBarHeight: 20,
    phases: [],
    currentPhase: '',
    phonebookMap: {},
    contacts: [],
    loading: true
  },

  onLoad: function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    this.loadPhonebooks()
  },

  loadPhonebooks: async function () {
    this.setData({ loading: true })

    try {
      // 从数据库获取所有电话本记录，每条记录就是一个 TAB
      const list = await api.phonebook.getList()
      // 去重：同一期号可能有多条记录，避免重复 TAB
      const phases = [...new Set(list.map(item => item.phase).filter(Boolean))]
      const phonebookMap = {}

      list.forEach(item => {
        if (!item.phase) return
        phonebookMap[item.phase] = this.normalizeContacts(item)
      })

      // 优先选中用户所在期号，否则选第一个
      const userPhase = app.globalData.userInfo && app.globalData.userInfo.phase
      const currentPhase = phases.includes(userPhase) ? userPhase : (phases[0] || '')

      this.setData({
        phases,
        currentPhase,
        phonebookMap,
        contacts: phonebookMap[currentPhase] || [],
        loading: false
      })
    } catch (err) {
      console.error('加载电话本失败', err)
      this.setData({ loading: false, contacts: [] })
      util.showToast('电话本加载失败')
    }
  },

  normalizeContacts: function (phonebook) {
    const rawContacts = Array.isArray(phonebook.list) && phonebook.list.length > 0
      ? phonebook.list
      : (Array.isArray(phonebook.contacts) ? phonebook.contacts : [])

    return rawContacts
      .filter(item => item && item.status !== 'deleted')
      .map((item, index) => {
        const phones = Array.isArray(item.phones) && item.phones.length > 0
          ? item.phones
          : (item.phonenumber || item.phone ? [item.phonenumber || item.phone] : [])

        return {
          ...item,
          _key: item._id || item.phonenumber || item.phone || item.name || String(index),
          phones,
          primaryPhone: phones[0] || '',
          role: item.role || item.category || '',
          note: item.note || item.description || ''
        }
      })
      .filter(item => item.name && item.primaryPhone)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0))
  },

  onPhaseTap: function (e) {
    const phase = e.currentTarget.dataset.phase
    if (!phase || phase === this.data.currentPhase) return

    this.setData({
      currentPhase: phase,
      contacts: this.data.phonebookMap[phase] || []
    })
  },

  onCallTap: function (e) {
    const phone = e.currentTarget.dataset.phone
    if (!phone) {
      util.showToast('暂无电话号码')
      return
    }

    wx.makePhoneCall({
      phoneNumber: String(phone).replace(/\s|-/g, ''),
      fail: (err) => {
        if (err.errMsg !== 'makePhoneCall:fail cancel' && err.errMsg !== 'makePhoneCall:fail user cancel') {
          util.showToast('拨打失败，请手动拨打')
        }
      }
    })
  },

  onBackTap: function () {
    wx.navigateBack({
      delta: 1,
      fail: () => {
        wx.switchTab({ url: '/pages/index/index' })
      }
    })
  },

  onShareAppMessage: function () {
    return {
      title: '高科麓湾社区电话本',
      path: `/pages/phonebook/phonebook`
    }
  }
})
