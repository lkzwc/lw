/**
 * utils/templateData.js - 订阅消息模板 data 构造器
 *
 * 模板字段名以公众平台「订阅消息 → 我的模板 → 详情」的关键词为准，
 * 在 config.subscribeTemplateFields 按「语义 → 字段名」配置。
 *
 * 规则：
 * - 模板里配置了的字段必须全部传值，少传会报 47003（argument invalid）
 * - 没有对应数据的字段用 fallback 补齐
 * - 按字段类型自动格式化时间值（传 Date 对象）：
 *     date* → YYYY-MM-DD    time* → HH:mm    其余 → 字符串原样
 * - 字符限制：thing≤20、name≤10（sendSubscribeMessage 云函数统一截断）
 */

const config = require('./config')
const util = require('./util')

/**
 * @param {string} templateKey - config.subscribeTemplateFields 的 key
 * @param {object} valueMap - 按语义传值 { title, content, time, name, extra1... }
 * @param {string} [fallback='查看详情'] - 无对应数据字段的填充值
 */
function buildTemplateData(templateKey, valueMap, fallback = '查看详情') {
  const fields = (config.subscribeTemplateFields || {})[templateKey] || {}
  const data = {}

  Object.keys(fields).forEach(semantic => {
    const field = fields[semantic]
    let v = valueMap[semantic]

    // 无对应数据时按字段类型兜底：date/time 填任意字符串会报 47003
    if (v === undefined || v === null || v === '') {
      const now = new Date()
      if (field.startsWith('date')) {
        data[field] = { value: util.formatDate(now, 'YYYY-MM-DD') }
      } else if (field.startsWith('time')) {
        data[field] = { value: util.formatDate(now, 'HH:mm') }
      } else {
        data[field] = { value: fallback }
      }
      return
    }

    // 按目标字段类型格式化 Date 值
    if (v instanceof Date) {
      if (field.startsWith('date')) {
        v = util.formatDate(v, 'YYYY-MM-DD')
      } else if (field.startsWith('time')) {
        v = util.formatDate(v, 'HH:mm')
      } else {
        v = util.formatTime(v)
      }
    }

    data[field] = { value: String(v) }
  })

  return data
}

module.exports = { buildTemplateData }
