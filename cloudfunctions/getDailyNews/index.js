// 云函数：获取「每天60秒读懂世界」新闻
// cloudfunctions/getDailyNews/index.js
//
// 说明：
//   小程序 web-view 无法打开未配置业务域名的第三方网页，
//   改为由云函数在服务端抓取公开 API（服务端请求不受域名白名单限制），
//   前端用原生列表渲染。
//
// 数据源（含备用源，主源失败自动切换）：
//   - https://60s.viki.moe/v2/60s
//   - https://60s-api.viki.moe/v2/60s

const cloud = require('wx-server-sdk')
const https = require('https')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const SOURCES = [
  'https://60s.viki.moe/v2/60s',
  'https://60s-api.viki.moe/v2/60s'
]

// 实例级缓存：新闻每天更新一次，10 分钟内复用结果，减少上游压力
const CACHE_TTL = 10 * 60 * 1000
let cache = { time: 0, payload: null }

/**
 * 简易 HTTPS GET JSON（支持有限次重定向）
 */
function fetchJson(url, redirects = 2) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      timeout: 8000,
      headers: { 'User-Agent': 'Mozilla/5.0 (MiniProgram CloudFunction)' }
    }, (res) => {
      // 跟随重定向
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume()
        resolve(fetchJson(res.headers.location, redirects - 1))
        return
      }
      if (res.statusCode !== 200) {
        res.resume()
        reject(new Error(`HTTP ${res.statusCode}`))
        return
      }
      let body = ''
      res.on('data', chunk => (body += chunk))
      res.on('end', () => {
        try {
          resolve(JSON.parse(body))
        } catch (e) {
          reject(new Error('响应 JSON 解析失败'))
        }
      })
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('请求超时')))
    req.on('error', reject)
  })
}

exports.main = async () => {
  // 命中实例缓存直接返回
  if (cache.payload && Date.now() - cache.time < CACHE_TTL) {
    return { ...cache.payload, cached: true }
  }

  let lastErr = null
  for (const url of SOURCES) {
    try {
      const res = await fetchJson(url)
      const d = res && res.data
      if (res.code === 200 && d && Array.isArray(d.news) && d.news.length > 0) {
        const payload = {
          success: true,
          data: {
            date: d.date || '',
            dayOfWeek: d.day_of_week || '',
            lunarDate: d.lunar_date || '',
            news: d.news,
            tip: d.tip || '',
            cover: d.cover || ''
          }
        }
        cache = { time: Date.now(), payload }
        return payload
      }
      lastErr = new Error('数据格式异常')
    } catch (err) {
      console.warn(`[getDailyNews] 源 ${url} 失败:`, err.message)
      lastErr = err
    }
  }

  console.error('[getDailyNews] 全部数据源失败:', lastErr && lastErr.message)
  return { success: false, errMsg: lastErr ? lastErr.message : '新闻获取失败' }
}
