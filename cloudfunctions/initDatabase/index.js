// 云函数：一键初始化数据库
// cloudfunctions/initDatabase/index.js
//
// 功能：
//   1. 创建项目所需的全部数据库集合（已存在的自动跳过）
//   2. 初始化电话本数据：通用 + 一期/二期/三期/四期
//
// 安全策略：
//   - users 集合已有用户时，仅允许管理员（users.isAdmin = true）调用
//   - users 集合为空（全新环境）时放行，首个注册用户之后会自动成为管理员

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const _ = db.command

// 项目全部集合（与 DATABASE.md 保持一致）
const COLLECTIONS = [
  'users',
  'posts',
  'comments',
  'skills',
  'notices',
  'discussions',
  'carpools',
  'activities',
  'timeline',
  'phonebooks',
  'subscriptions',
  'notifications',
  'system_logs'
]

// 电话本初始数据：通用（排序 0，展示在最前）
const PHONEBOOK_SEEDS = [
  {
    phase: '通用',
    sort: 0,
    list: [
      { name: '红旗卫生服务中心', phonenumber: '029-83568960' },
      { name: '红旗派出所', phonenumber: '029-83584509' },
      { name: '红旗街道办事处', phonenumber: '029-83590212' },
      { name: '灞桥区住建局', phonenumber: '029-83511092' },
      { name: '红旗市场监管所', phonenumber: '029-83535552' },
      { name: '红旗司法所', phonenumber: '029-83590218' },
      { name: '红旗城管', phonenumber: '029-83590238' },
      { name: '电力服务监督', phonenumber: '029-83301234' },
      { name: '自来水客服电话', phonenumber: '83249903' },
      { name: '天然气客服', phonenumber: '96777' }
    ]
  },
  { phase: '一期', sort: 1, list: [] },
  { phase: '二期', sort: 2, list: [] },
  { phase: '三期', sort: 3, list: [] },
  { phase: '四期', sort: 4, list: [] }
]

// 创建集合，已存在时跳过
async function ensureCollection(name) {
  try {
    await db.createCollection(name)
    return 'created'
  } catch (err) {
    // 集合已存在（-501001 / already exists）视为成功
    const msg = err.errMsg || err.message || ''
    if (err.errCode === -501001 || /already exist/i.test(msg)) {
      return 'exists'
    }
    throw err
  }
}

exports.main = async () => {
  const { OPENID } = cloud.getWXContext()

  try {
    // 1. 权限校验（先于任何写操作）
    //    users 集合已有用户时，仅管理员可执行初始化；
    //    users 集合不存在或为空（全新环境）时放行，首个注册用户之后自动成为管理员
    let userTotal = 0
    try {
      const userCountRes = await db.collection('users').count()
      userTotal = userCountRes.total
    } catch (e) {
      // users 集合不存在 → 全新环境，放行
      userTotal = 0
    }

    if (userTotal > 0) {
      const adminRes = await db.collection('users')
        .where({ _openid: OPENID, isAdmin: true })
        .count()
      if (adminRes.total === 0) {
        return { success: false, errMsg: '仅管理员可执行数据库初始化' }
      }
    }

    // 2. 创建全部集合
    const collections = {}
    for (const name of COLLECTIONS) {
      collections[name] = await ensureCollection(name)
    }
    const createdCount = Object.values(collections).filter(s => s === 'created').length

    // 3. 初始化电话本：只补充缺失的期号，不覆盖已有数据
    const phonebooks = { added: [], skipped: [] }
    for (const seed of PHONEBOOK_SEEDS) {
      const existRes = await db.collection('phonebooks')
        .where({ phase: seed.phase, status: _.neq('deleted') })
        .count()

      if (existRes.total > 0) {
        phonebooks.skipped.push(seed.phase)
        continue
      }

      await db.collection('phonebooks').add({
        data: {
          phase: seed.phase,
          sort: seed.sort,
          list: seed.list,
          status: 'active',
          createTime: db.serverDate(),
          updateTime: db.serverDate()
        }
      })
      phonebooks.added.push(seed.phase)
    }

    const result = {
      success: true,
      collections,
      createdCount,
      phonebooks
    }

    console.log('[initDatabase] 初始化完成', JSON.stringify(result))
    return result
  } catch (err) {
    console.error('[initDatabase] 初始化失败', err)
    return { success: false, errMsg: err.errMsg || err.message || '初始化失败' }
  }
}
