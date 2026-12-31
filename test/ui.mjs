import assert from 'node:assert/strict'
export async function check(page, api, assistantRequests, setFailure) {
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
    await page.getByText('概述', { exact: true }).last().click()
    const preview = page.getByAltText('工具有变，复验后自动恢复')
    await preview.waitFor()
    await preview.evaluate((img) => img.decode())
    assert.equal(await preview.evaluate((img) => img.naturalWidth), 960)
    await snap('overview')
    await page.getByText('设置', { exact: true }).last().click()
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
    const roleText = l('.split textarea')
    await roleText.fill('较长的角色说明\n'.repeat(16))
    await page.waitForTimeout(320)
    const [contentHeight, visibleHeight] = await roleText.evaluate((t) => [t.scrollHeight, t.clientHeight])
    assert(contentHeight <= visibleHeight + 1 && visibleHeight > 300)
    await l('textarea').fill('这是验证样本')
    assert((await roleText.boundingBox()).height < 150)
    await l('article').evaluate((a) => (a.scrollTop = 0))
    await l('.sample .anchor').click()
    await page.locator('.sampleMenu button').nth(1).click()
    await page.waitForTimeout(380)
    await snap('samples')
    assert((await l('.sample .anchor').boundingBox()).y >= (await l('article').boundingBox()).y)
    assert(await l('.split pre').textContent())
    assert.equal(await l('textarea').inputValue(), '这是验证样本')
    assert(
      Math.abs((await l('.split pre').boundingBox()).width - (await l('textarea').boundingBox()).width) < 1,
    )
    await l('.sample .anchor').click()
    await l('.sampleMenu button').click()
    assert.equal(await l('.split pre').count(), 0)
    assert.equal(await l('textarea').inputValue(), '这是验证样本')
    await l('.role').click()
    for (const selector of ['.search']) {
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
    assert.equal(await l('.analyze').textContent(), '分析')
    await l('.analyze').click()
    await click('已是最新，无需翻译')
    await l('.translation').waitFor({ state: 'hidden' })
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
    const choices = l('.toolList')
    await choices.evaluate(async (menu) => {
      await Promise.allSettled(menu.getAnimations().map((a) => a.finished))
      menu.scrollTop = menu.scrollHeight
    })
    await choices.getByText('write', { exact: true }).click()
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
    assert.equal(await page.locator('.ps-root .analyze').count(), 1)
    const fold = l('.fold')
    assert.equal(await fold.getAttribute('aria-expanded'), 'false')
    await fold.click()
    const notes = page.locator('.ps-root article > .grid .card p')
    assert((await notes.count()) > 0)
    assert((await notes.allTextContents()).every((v) => v === '测试说明'))
    await fold.click()
    await l('#save').click()
    await modal.waitFor({ state: 'hidden' })
    await l('#tiles .preset + #add').waitFor()
    await l('#add').click()
    assert.equal(await l('.analyze').textContent(), '分析')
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
    assert.equal((await api('samples')).find((i) => i.name === '新建测试').text, '这是验证样本')
    await l('#name').fill('第二张')
    await l('#save').click()
    await modal.waitFor({ state: 'hidden' })
    await l('.testBar .auxButton').click()
    await click('读取成功，可执行预设验证。')
    const endpoint = '**/api/preset-studio'
    const removedTool = async (route) => {
      const response = await route.fetch()
      const json = await response.json()
      if (json?.records?.[1]) {
        json.records[1].baseline = ['removed_tool']
        json.records[1].review = null
      }
      await route.fulfill({ response, json })
    }
    await page.route(endpoint, removedTool)
    await page.reload()
    await page.waitForTimeout(750)
    if (!(await l('#tiles').isVisible())) {
      if (!(await page.getByText('预设管理器', { exact: true }).first().isVisible())) await click('插件')
      await click('预设管理器')
    }
    await l('.verify').waitFor()
    await page.unroute(endpoint, removedTool)
    await l('.pin.stop').hover()
    const tip = l('.pin.stop em')
    assert.equal(await tip.textContent(), '工具扫描')
    assert(await tip.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await snap('tooltip')
    await l('.verify').click()
    await click('请先点击「就绪」读取辅助模型设置。')
    await l('.testBar .auxButton').click()
    await click('读取成功，可执行预设验证。')
    setFailure(true)
    await l('.verify').click()
    await l('.badTest').waitFor({ timeout: 35000 })
    assert.match(await l('.badTest').innerText(), /HTTP 401/)
    assert.equal((await api('state')).records[0].loaded, false)
    setFailure(false)
    await l('.verify').click()
    await l('[data-kind=running]').waitFor()

    await l('[data-kind=ok]').waitFor({ timeout: 25000 })
    await snap('home')
    assert.equal(await l('.testBar .auxButton').textContent(), '就绪')
    await page.setViewportSize({ width: 1560, height: 900 })
    assert.ok((await l('#tiles').boundingBox()).height >= 622)
    const { columns, width } = await l('#tiles').evaluate((el) => ({
      columns: getComputedStyle(el).gridTemplateColumns.split(' ').length,
      width: el.getBoundingClientRect().width,
    }))
    assert.equal(columns, width <= 516 ? 1 : width <= 736 ? 2 : 3)
    console.log('Responsive grid', width, columns)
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
    await page.reload()
    await page.waitForTimeout(750)
    if (!(await l('#tiles').isVisible())) {
      if (!(await page.getByText('预设管理器', { exact: true }).first().isVisible())) await click('插件')
      await click('预设管理器')
    }
    await l('#add').waitFor()
    assert.equal(await l('.testBar .auxButton').textContent(), '就绪')
    console.log('UI passed')
  } catch (e) {
    await snap('error')
    throw e
  }
}
