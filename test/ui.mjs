import assert from 'node:assert/strict'
export async function check(page, api, assistantRequests) {
  const click = (text) => page.getByText(text, { exact: true }).first().click()
  if (await page.getByText('继续', { exact: true }).count()) await click('继续')
  await page.waitForTimeout(650)
  await page.keyboard.press('Escape')
  await click('插件')
  await page.waitForTimeout(500)
  await click('预设管理器')
  const l = (s) => page.locator('.ps-root ' + s).first(),
    modal = l('dialog.editor')
  const snap = async (name) => {
    if (process.env.STUDIO_PREVIEW)
      await page.screenshot({ path: process.env.STUDIO_PREVIEW + name + '.png' })
  }
  try {
    await l('#add').click()
    await page.waitForTimeout(320)
    await page.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
    await l('#add').click()
    await l('#name').fill('新建测试')
    await page.waitForTimeout(350)
    for (const chrome of [40, 0, 40]) {
      await page.evaluate(
        (px) => document.documentElement.style.setProperty('--dsh-frame-chrome-top', px + 'px'),
        chrome,
      )
      const bounds = await modal.boundingBox()
      assert.ok(Math.abs(bounds.y - chrome - bounds.x) < 1)
      assert.ok(Math.abs(page.viewportSize().height - bounds.y - bounds.height - bounds.x) < 1)
    }
    await snap('editor')
    await l('.role').click()
    await l('textarea').fill('这是验证样本')
    await l('.role').click()
    for (const selector of ['.search', '.analyze']) {
      const pill = l(selector)
      const expanded = () => pill.evaluate((el) => el.classList.contains('expanded'))
      await pill.hover()
      await page.waitForTimeout(350)
      await l('#name').hover()
      await page.waitForTimeout(700)
      assert.ok(await expanded())
      await pill.hover()
      await page.waitForTimeout(450)
      assert.ok(await expanded())
      await l('#name').click()
      assert.ok(!(await expanded()))
      await pill.hover()
      await page.waitForTimeout(350)
      await l('#name').hover()
      await page.waitForTimeout(1150)
      assert.ok(!(await expanded()))
    }
    await l('.search').hover()
    await l('input[type=search]').fill('write')
    await page.getByRole('switch', { name: 'write', exact: true }).click()
    await l('input[type=search]').fill('')
    await l('.analyze').hover()
    await page.waitForTimeout(400)
    await l('.model').click()
    await page.waitForTimeout(240)
    await snap('menu')
    const rows = await l('.choices')
      .locator('[role=option]')
      .evaluateAll((buttons) =>
        buttons.map((b) => [b.offsetHeight, b.lastElementChild.scrollWidth > b.lastElementChild.clientWidth]),
      )
    assert.ok(rows.length >= 7 && rows.every(([h]) => h === 52), JSON.stringify(rows))
    assert.ok(rows.some(([, truncated]) => truncated))
    const rect = await l('.analyze').boundingBox(),
      float = await l('.choices').boundingBox()
    assert.ok(
      Math.abs(rect.x - float.x) < 1 && Math.abs(rect.width - float.width) < 1,
      '模型面板没有与胶囊对齐',
    )
    await page.mouse.move(rect.x + 12, rect.y + rect.height + 3)
    await page.waitForTimeout(280)
    assert.ok(await l('.choices').isVisible())
    await l('[role=option]').click()
    await l('.analyze>button').click()
    await page.waitForFunction(() =>
      document.querySelector('.ps-root footer small')?.textContent.includes('已更新'),
    )
    await l('.analyze>button').click()
    await click('知道了')
    const scrollToTools = async () => {
      await l('article').evaluate((a) => {
        a.scrollTop +=
          a.querySelector('.head').getBoundingClientRect().top - a.getBoundingClientRect().top - 5
      })
      await l('.helpToggle.visible').waitFor()
    }
    const layout = () =>
      page.locator('.ps-root article .card').evaluateAll((cards) =>
        cards.map((c) => {
          const r = c.getBoundingClientRect()
          return [r.x, r.y, r.width, r.height]
        }),
      )
    await scrollToTools()
    const before = await layout()
    await l('.helpToggle').click()
    await page.waitForTimeout(300)
    assert.deepEqual(await layout(), before)
    await snap('assistant')
    await click('想了解哪个工具？')
    const draft = l('.helper textarea')
    await l('.helper .plus').click()
    await l('.toolList').getByText('write', { exact: true }).click()
    await draft.fill('它做什么？')
    await draft.press('Enter')
    assert.equal(assistantRequests.length, 0)
    await l('.helperTop [role=option]').click()
    await draft.press('Enter')
    await click('助手答复1')
    await draft.fill('关闭后呢？')
    await l('.helpToggle').click()
    await page.waitForTimeout(240)
    assert.deepEqual(await layout(), before)
    await l('.helpToggle').click()
    assert.equal(await draft.inputValue(), '关闭后呢？')
    await draft.press('Enter')
    await click('助手答复2')
    const req = assistantRequests[1],
      payload = JSON.stringify(req.messages)
    assert(!req.tools?.length)
    for (const part of ['write', '它做什么', '助手答复1', '关闭后呢', '测试说明'])
      assert(payload.includes(part), part)
    assert(!payload.includes('这是验证样本'))
    await l('.helpToggle').click()
    await l('.helpToggle').click()
    await l('.helperTop>button').click()
    await page.locator('.helperTop [role=option]').nth(1).click()
    await draft.fill('失败重试')
    await draft.press('Enter')
    await l('.helper [role=alert]').waitFor()
    assert.equal(await draft.inputValue(), '失败重试')
    await page.keyboard.press('Escape')
    await l('.helper[inert]').waitFor({ state: 'attached' })
    assert(await modal.isVisible())
    console.log('Assistant passed')
    const bottom = page.locator('.ps-root .analyze').last()
    await bottom.evaluate((el) => el.scrollIntoView({ block: 'end' }))
    await bottom.hover()
    await page.waitForTimeout(390)
    await bottom.locator('.model').click()
    await page.waitForTimeout(260)
    const panel = await l('.choices').boundingBox(),
      anchor = await bottom.boundingBox()
    assert.ok(
      panel.y + panel.height <= anchor.y + 1 || panel.y >= anchor.y + anchor.height - 1,
      JSON.stringify({ panel, anchor }),
    )
    assert.ok(panel.y >= 0 && panel.y + panel.height <= page.viewportSize().height)
    await l('[role=option]').click()
    await l('#save').click()
    await modal.waitFor({ state: 'hidden' })
    await l('#tiles .preset + #add').waitFor()
    await l('#add').click()
    assert.equal(await l('.analyze>button').getAttribute('aria-disabled'), 'true')
    await scrollToTools()
    await l('.helpToggle').click()
    await click('想了解哪个工具？')
    assert.equal(await l('.helperTop>button').innerText(), '模型')
    await draft.fill('取消清空')
    await click('取消')
    await modal.waitFor({ state: 'hidden' })
    await l('#add').click()
    await scrollToTools()
    await l('.helpToggle').click()
    assert.equal(await draft.inputValue(), '')
    await l('.helpToggle').click()
    await l('#name').fill('第二张')
    await l('#save').click()
    await modal.waitFor({ state: 'hidden' })
    await l('.verify').click()
    await click('知道了')
    await l('.testPanel').hover()
    await page.waitForTimeout(370)
    await l('.testSegment button:first-child').click()
    await page.locator('.testBridge button').nth(1).click()
    await page.locator('.testBridge button').nth(1).click()
    await l('.testSegment button:last-child').click()
    await l('.verify').click()
    await l('.badTest').waitFor({ timeout: 35000 })
    await snap('failed')
    assert.equal(await l('.testHint span').textContent(), '在线模型不可用')
    assert.equal((await api('state')).records[0].loaded, false)
    await l('.testPanel').hover()
    await page.waitForTimeout(370)
    await l('.testSegment button:first-child').click()
    await l('.testBridge button').click()
    await l('.testBridge button').waitFor()
    await page.waitForTimeout(300)
    await snap('picker')
    await l('.testBridge button').click()
    await l('.testSegment button:last-child').click()
    await l('.verify').click()
    await l('[data-kind=running]').waitFor()
    await l('[data-kind=ok]').waitFor({ timeout: 25000 })
    await snap('home')
    assert.equal(await l('.testSegment button:last-child').textContent(), '就绪')
    assert.ok((await l('#tiles').boundingBox()).height >= 622)
    assert.equal(
      await l('#tiles').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
      3,
    )
    assert.equal(await l('.openTile b').textContent(), '新建测试')
    await l('.verify').click()
    await click('知道了')
    for (const [text, active] of [
      ['停用', false],
      ['启用', true],
    ]) {
      await l('.more').click()
      assert.equal(await l('.actions button').textContent(), text)
      await l('.actions button').click()
      await l('.more:enabled').waitFor()
      assert.equal((await api('state')).records[0].loaded, active)
    }
    await l('.openTile').click()
    await modal.waitFor()
    for (const width of [1180, 840, 420]) {
      await page.setViewportSize({ width, height: 820 })
      assert.ok(await l('article').evaluate((n) => n.scrollWidth <= n.clientWidth + 2))
    }
    await l('#name').fill('修改测试')
    await l('#save').click()
    await modal.waitFor({ state: 'hidden' })
    assert.equal(await l('.verify>span').textContent(), '复验')
    for (let i = 0; i < 2; i++) {
      await l('.more').click()
      await click('删除')
      await click('确认删除')
      await page.waitForFunction((n) => document.querySelectorAll('.ps-root .preset').length === n, 1 - i)
    }
    await page.setViewportSize({ width: 1160, height: 820 })
    await page.getByText('插件', { exact: true }).last().click()
    await l('#tiles').waitFor({ state: 'hidden' })
    await click('预设管理器')
    await l('#add').waitFor()
    assert.equal(await l('.testSegment button:last-child').textContent(), '测试')
    console.log('UI passed')
  } catch (e) {
    await snap('error')
    throw e
  }
}
