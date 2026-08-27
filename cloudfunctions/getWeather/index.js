// 云函数：天气查询
// cloudfunctions/getWeather/index.js
//
// 说明：
//   小程序端 wx.request 线上环境强制校验 request 合法域名，
//   wttr.in（境外域名）无法加入白名单，线上天气加载失败。
//   改为云函数服务端抓取（服务端请求不受域名白名单限制）。
//
// 数据源：wttr.in（免费、无需 API Key）
// 缓存：实例级缓存 10 分钟（按城市区分）

const cloud = require('wx-server-sdk')
const https = require('https')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const CACHE_TTL = 10 * 60 * 1000
let cache = { time: 0, city: '', payload: null }

/**
 * 简易 HTTPS GET JSON（支持有限次重定向）
 */
function fetchJson(url, redirects = 2) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      timeout: 8000,
      headers: { 'User-Agent': 'Mozilla/5.0 (MiniProgram CloudFunction)' }
    }, (res) => {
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

exports.main = async (event) => {
  const city = ((event && event.city) || '西安').trim()

  // 命中实例缓存直接返回
  if (cache.payload && cache.city === city && Date.now() - cache.time < CACHE_TTL) {
    return { ...cache.payload, cached: true }
  }

  const url = `https://wttr.in/${encodeURIComponent(city)}?format=j1`

  try {
    const res = await fetchJson(url)
    const cc = res.current_condition && res.current_condition[0]
    const today = res.weather && res.weather[0]
    if (!cc) {
      throw new Error('天气数据格式异常')
    }

    const payload = {
      success: true,
      data: {
        weatherCode: cc.weatherCode,
        tempC: cc.temp_C,
        feelsLikeC: cc.FeelsLikeC,
        humidity: cc.humidity,
        windspeedKmph: cc.windspeedKmph,
        winddir16Point: cc.winddir16Point,
        maxtempC: today ? today.maxtempC : null,
        mintempC: today ? today.mintempC : null
      }
    }

    cache = { time: Date.now(), city, payload }
    return payload
  } catch (err) {
    console.error('[getWeather] 获取失败:', err.message)
    return { success: false, errMsg: err.message || '天气获取失败' }
  }
}
