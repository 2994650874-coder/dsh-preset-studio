import test from 'node:test'
import assert from 'node:assert/strict'
import { failure, status } from '../src/status.js'

test('接口错误整条标红，阶段失败只标记对应位置', () => {
  assert.deepEqual(failure('接口异常', 2).slice(0, 4), ['fail', '异常', 100, -1])
  for (const [message, index, percent] of [
    ['工具清单为空', 0, 18],
    ['权限异常', 1, 43],
    ['请求超时', 2, 70],
    ['ENOSPC', 3, 96],
  ]) {
    const result = failure(message, index)
    assert.deepEqual(result.slice(0, 4), ['fail', '异常', percent, index])
    assert.ok(result[4] && result[5])
  }
})

test('新增工具保留通过进度，停用覆盖历史状态', () => {
  const data = { signature: 'test', tools: [{ name: 'read' }] }
  const record = { active: { signature: 'test' }, loaded: true }
  assert.deepEqual(status(record, data), ['ok', '成功', 100])
  record.added = ['read']
  assert.deepEqual(status(record, data).slice(0, 4), ['warn', '新增', 100, 0])
  record.disabled = true
  assert.deepEqual(status(record, data), ['off', '停用', 100])
})
