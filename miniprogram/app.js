// app.js
App({
  globalData: {
    env: "home-d1g4f2kcnf409bde5", // 云开发环境ID
    userInfo: null,
    isLoggedIn: false,
    openid: null,
    isAdmin: false,
    isBanned: false
  },

  onLaunch: function () {
    // 初始化云开发
    if (!wx.cloud) {
      console.error("请使用 2.2.3 或以上的基础库以使用云能力");
    } else {
      wx.cloud.init({
        env: this.globalData.env,
        traceUser: true,
      });
    }

    // 检查登录状态
    this.checkLoginStatus();
  },

  // 检查登录状态（本地 + 云端双重恢复）
  checkLoginStatus: function () {
    const userInfo = wx.getStorageSync('userInfo');
    const openid = wx.getStorageSync('openid');
    
    if (userInfo && openid) {
      this.globalData.userInfo = userInfo;
      this.globalData.openid = openid;
      this.globalData.isLoggedIn = true;
      this.globalData.isBanned = !!wx.getStorageSync('isBanned');
      this.checkAdminStatus(openid);
      return;
    }

    // 本地缓存为空，尝试从云端恢复
    this.restoreFromCloud();
  },

  // 从云数据库恢复用户信息
  restoreFromCloud: async function () {
    try {
      const openidRes = await wx.cloud.callFunction({ name: 'getOpenId' });
      const openid = openidRes.result.openid;
      if (!openid) return;

      const db = wx.cloud.database();
      const userRes = await db.collection('users')
        .where({ _openid: openid })
        .field({ nickName: true, avatarUrl: true, phase: true, building: true, isBanned: true })
        .get();

      if (userRes.data.length > 0) {
        const u = userRes.data[0];
        const userInfo = {
          nickName: u.nickName || '邻居',
          avatarUrl: u.avatarUrl || '',
          phase: u.phase || '',
          building: u.building || ''
        };
        this.globalData.userInfo = userInfo;
        this.globalData.openid = openid;
        this.globalData.isLoggedIn = true;
        this.globalData.isBanned = !!u.isBanned;
        wx.setStorageSync('userInfo', userInfo);
        wx.setStorageSync('openid', openid);
        wx.setStorageSync('isBanned', !!u.isBanned);
        this.checkAdminStatus(openid);
      }
    } catch (err) {
      console.warn('云端恢复登录失败', err);
    }
  },

  // 检查管理员状态（从 users 集合读取 isAdmin 标记，首个注册用户即为管理员）
  checkAdminStatus: async function (openid) {
    try {
      const db = wx.cloud.database();
      const res = await db.collection('users')
        .where({ _openid: openid })
        .field({ isAdmin: true })
        .get();
      if (res.data.length > 0 && res.data[0].isAdmin) {
        this.globalData.isAdmin = true;
        wx.setStorageSync('isAdmin', true);
      }
    } catch (err) {
      console.warn('检查管理员状态失败', err);
    }
  },

  // 用户登录（纯云端方案，无需 wx.getUserProfile）
  login: function () {
    return new Promise((resolve, reject) => {
      wx.cloud.callFunction({
        name: 'getOpenId',
        success: async (openidRes) => {
          const openid = openidRes.result.openid

          // 检查用户是否已存在
          const db = wx.cloud.database()
          const existRes = await db.collection('users').where({ _openid: openid }).get()

          let userInfo
          if (existRes.data.length === 0) {
            // 新用户：创建默认资料；首个注册用户自动成为管理员
            const countRes = await db.collection('users').count()
            const isFirstUser = countRes.total === 0
            const defaultInfo = { nickName: '邻居', avatarUrl: '', phase: '', building: '' }
            await db.collection('users').add({
              data: {
                ...defaultInfo,
                isAdmin: isFirstUser,
                createTime: db.serverDate(),
                updateTime: db.serverDate()
              }
            })
            userInfo = defaultInfo
            if (isFirstUser) {
              this.globalData.isAdmin = true
              wx.setStorageSync('isAdmin', true)
            }
          } else {
            // 老用户：读取现有资料
            const u = existRes.data[0]
            userInfo = {
              nickName: u.nickName || '邻居',
              avatarUrl: u.avatarUrl || '',
              phase: u.phase || '',
              building: u.building || ''
            }
            this.globalData.isBanned = !!u.isBanned
          }

          this.globalData.userInfo = userInfo
          this.globalData.openid = openid
          this.globalData.isLoggedIn = true

          wx.setStorageSync('userInfo', userInfo)
          wx.setStorageSync('openid', openid)
          wx.setStorageSync('isBanned', this.globalData.isBanned)
          this.checkAdminStatus(openid)

          resolve(userInfo)
        },
        fail: (err) => reject(err)
      })
    })
  },

  // 上传头像到云存储，返回永久 fileID
  uploadAvatar: function (avatarUrl, openid) {
    return new Promise((resolve) => {
      // 已经是云存储 fileID，无需再上传
      if (avatarUrl && avatarUrl.startsWith('cloud://')) {
        resolve(avatarUrl)
        return
      }

      // 本地临时文件（chooseAvatar 返回），直接上传
      if (avatarUrl && (avatarUrl.startsWith('wxfile://') || avatarUrl.startsWith('http://tmp/'))) {
        const cloudPath = `avatars/${openid}.jpg`
        wx.cloud.uploadFile({
          cloudPath,
          filePath: avatarUrl,
          success: (uploadRes) => resolve(uploadRes.fileID),
          fail: () => resolve('')
        })
        return
      }

      // 微信头像 URL（http/https），先下载再上传
      if (avatarUrl && avatarUrl.startsWith('http')) {
        wx.downloadFile({
          url: avatarUrl,
          success: (downloadRes) => {
            if (downloadRes.statusCode !== 200) {
              resolve('')
              return
            }
            const cloudPath = `avatars/${openid}.jpg`
            wx.cloud.uploadFile({
              cloudPath,
              filePath: downloadRes.tempFilePath,
              success: (uploadRes) => resolve(uploadRes.fileID),
              fail: () => resolve('')
            })
          },
          fail: () => resolve('')
        })
        return
      }

      // 未知来源，返回空
      resolve('')
    })
  },

  // 保存用户信息到数据库
  saveUserInfo: async function (userInfo, openid) {
    const db = wx.cloud.database();

    // 将头像上传到云存储，获取永久链接
    const avatarUrl = await this.uploadAvatar(userInfo.avatarUrl, openid)

    // 检查用户是否已存在
    const existRes = await db.collection('users').where({
      _openid: openid
    }).get()

    if (existRes.data.length === 0) {
      // 新用户；首个注册用户自动成为管理员
      const countRes = await db.collection('users').count()
      const isFirstUser = countRes.total === 0
      await db.collection('users').add({
        data: {
          nickName: userInfo.nickName,
          avatarUrl,
          isAdmin: isFirstUser,
          createTime: db.serverDate(),
          updateTime: db.serverDate()
        }
      });
      if (isFirstUser) {
        this.globalData.isAdmin = true;
        wx.setStorageSync('isAdmin', true);
      }
    } else {
      // 更新用户信息（头像每次登录都刷新，确保最新）
      const existing = existRes.data[0]
      await db.collection('users').doc(existing._id).update({
        data: {
          nickName: userInfo.nickName,
          avatarUrl,
          updateTime: db.serverDate()
        }
      });

      if (existing.isAdmin) {
        this.globalData.isAdmin = true;
        wx.setStorageSync('isAdmin', true);
      }
    }

    // 检查管理员状态
    this.checkAdminStatus(openid);
  },

  // 退出登录
  logout: function () {
    this.globalData.userInfo = null;
    this.globalData.openid = null;
    this.globalData.isLoggedIn = false;
    this.globalData.isAdmin = false;
    this.globalData.isBanned = false;
    
    wx.removeStorageSync('userInfo');
    wx.removeStorageSync('openid');
    wx.removeStorageSync('isAdmin');
    wx.removeStorageSync('isBanned');
  }
});
