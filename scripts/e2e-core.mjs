import { chromium } from 'playwright-core'

const PORT = Number(process.env.WT_PORT || 7802)
const BASE = `http://127.0.0.1:${PORT}`
// 2x2 红色 JPEG，用来验证粘贴上传，不依赖外部 fixture
const SAMPLE_JPEG_B64 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDiqKKK8A/Wz//Z'

const results = []
const log = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

// ---------- 准备一个干净的行程 ----------
const created = await (
  await fetch(`${BASE}/api/trips`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: 'E2E 自动化测试',
      startDate: '2027-05-01',
      endDate: '2027-05-03',
    }),
  })
).json()
const tripId = created.trip.id
console.log('trip', tripId)

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []
const failed = []
page.on('response', (r) => {
  if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`)
})
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
page.on('pageerror', (e) => errors.push(String(e)))

const dialog = () => page.locator('[role="dialog"]')
/**
 * 时间字段现在是时钟拨盘：点开 → 点表盘取小时 → 自动切分钟 → 再点表盘取分钟。
 * 用几何角度算坐标，不依赖 SVG 文本。
 */
async function setTime(scope, id, hour, minute) {
  await scope.locator(`#${id}`).first().click()
  const face = page.locator('svg.dial-face').first()
  await face.waitFor({ state: 'visible' })
  const box = await face.boundingBox()
  if (!box) throw new Error('表盘没渲染')
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const radius = box.width * (92 / 232)
  const tap = async (value, total) => {
    const angle = (value / total) * Math.PI * 2 - Math.PI / 2
    await page.mouse.click(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius)
    await page.waitForTimeout(260)
  }
  await tap(hour, 24)
  await tap(minute, 60)
  await page.getByRole('button', { name: '完成' }).last().click()
  await page.waitForTimeout(300)
}

const saveDialog = async () => {
  await dialog().getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(1200)
}

async function step(name, fn) {
  try {
    await fn()
    log(name, true)
  } catch (e) {
    log(name, false, e.message.split('\n')[0].slice(0, 120))
    await page.keyboard.press('Escape').catch(() => {})
    await page.waitForTimeout(300)
  }
}

await page.goto(`${BASE}/#/trip/${tripId}`, { waitUntil: 'networkidle' })
await page.waitForTimeout(800)

// ---------- 1. 首页三视图 ----------
await step('首页卡片/列表/树状切换', async () => {
  await page.goto(`${BASE}/#/`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  for (const label of ['列表', '树状', '卡片']) {
    await page.getByRole('tab', { name: label, exact: true }).click()
    await page.waitForTimeout(350)
    const count = await page.locator('main, body').first().innerText()
    if (!count.includes('我的旅行')) throw new Error(`${label} 视图没渲染`)
  }
})

// ---------- 2. 时间线：新增一条出行 ----------
await step('时间线新增条目', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '添加子项' }).first().click()
  await page.waitForTimeout(500)
  await dialog().locator('#item-title').fill('时间线测试项')
  await saveDialog()
  await page.waitForTimeout(600)
  if (!(await page.getByText('时间线测试项').first().isVisible())) throw new Error('列表里没出现')
})

// ---------- 3. 地点：建城市 + 加地点 ----------
await step('地点：建城市并加一个地点', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/place`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '城市', exact: true }).first().click()
  await page.waitForTimeout(500)
  await page.locator('#city-name').fill('测试城')
  await dialog().getByRole('button', { name: '创建城市' }).click()
  await page.waitForTimeout(1500)
  const card = page.locator('article').filter({ hasText: '测试城' }).first()
  await card.getByRole('button', { name: '加地点' }).click()
  await page.waitForTimeout(500)
  await dialog().locator('#item-title').fill('测试机场')
  await saveDialog()
  await page.waitForTimeout(800)
  if (!(await page.getByText('测试城').first().isVisible())) throw new Error('城市卡片没出现')
  if (!(await card.getByText('测试机场').first().isVisible()))
    throw new Error('地点行没出现在这张城市卡里')
})

// ---------- 3b. 城市大卡片：折叠 / 展开 ----------
await step('城市大卡片：折叠后只剩名字与数量，展开恢复', async () => {
  const card = page.locator('article').filter({ hasText: '测试城' }).first()
  await page.getByRole('button', { name: '折叠 测试城' }).click()
  await page.waitForTimeout(400)
  if (
    await card
      .getByText('测试机场')
      .first()
      .isVisible()
      .catch(() => false)
  ) {
    throw new Error('折叠后地点条还在')
  }
  const head = page.getByRole('button', { name: '展开 测试城' })
  if (!(await head.isVisible())) throw new Error('折叠态没出现「展开」')
  await head.click()
  await page.waitForTimeout(400)
  if (!(await page.getByText('测试机场').first().isVisible())) throw new Error('展开后地点条没回来')
})

// ---------- 3c. 添加子项：地点类型换新 + 选择记忆 ----------
await step('添加子项：地点分类是 景点/机场/酒店/车站/餐饮，选过的下次还在', async () => {
  const openPlace = async () => {
    await page
      .getByRole('button', { name: /添加地点/ })
      .first()
      .click()
    await page.waitForTimeout(400)
    return dialog()
  }

  let box = await openPlace()
  const labels = await box.locator('[role="radio"]').allInnerTexts()
  for (const label of ['景点', '机场', '酒店', '车站', '餐饮']) {
    if (!labels.includes(label)) throw new Error(`地点类型缺少「${label}」：${labels.join('/')}`)
  }
  if (!labels.includes('餐饮') || labels.includes('其他'))
    throw new Error(`地点类型还是旧的一套：${labels.join('/')}`)

  await box.locator('[role="radio"]', { hasText: '餐饮' }).first().click()
  await page.waitForTimeout(200)
  await box.getByRole('button', { name: '取消' }).click()
  await page.waitForTimeout(300)

  box = await openPlace()
  const picked = await box.locator('[role="radio"][aria-checked="true"]').allInnerTexts()
  if (!picked.includes('餐饮')) throw new Error(`上次选的类型没记住：${picked.join('/')}`)
  await box.getByRole('button', { name: '取消' }).click()
  await page.waitForTimeout(300)
})

// ---------- 4. 交通：飞机票 ----------
await step('交通：新增飞机票', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/transport`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '添加交通' }).first().click()
  await page.waitForTimeout(600)
  await dialog().locator('#item-from').first().fill('测试机场')
  await dialog().locator('#item-to').first().fill('测试车站')
  await dialog().locator('#item-date').first().fill('2027-05-01')
  await setTime(dialog(), 'item-start', 9, 0)
  await setTime(dialog(), 'item-end', 11, 0)
  await dialog().locator('#item-code').first().fill('CA1234')
  // 机票价格按人填：一人一张
  await dialog().locator('#fare-name-0').first().fill('测试乘客')
  await dialog().locator('#fare-price-0').first().fill('680')
  await saveDialog()
  await page.waitForTimeout(600)
  if (!(await page.locator('article.ticket').first().isVisible())) throw new Error('票据没渲染')
})

// ---------- 4b. 市域轨道：按段选城市/线路/站 ----------
await step('市域轨道：两段不同线路，换乘站取下一段上车站', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/transport`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '添加交通' }).first().click()
  await page.waitForTimeout(600)
  await dialog().locator('#item-from').first().fill('会展中心站')
  await dialog().locator('#item-to').first().fill('机场站')
  await dialog().locator('#item-date').first().fill('2027-05-01')
  await dialog().getByRole('radio', { name: '市域轨道' }).click()
  await page.waitForTimeout(300)

  const citySelect = dialog().locator('#leg-city-0')
  await citySelect.selectOption('shenzhen')
  await dialog().locator('#leg-line-0').selectOption('1号线')
  await dialog().locator('#leg-from-0').fill('会展中心')
  await dialog().locator('#leg-to-0').fill('车公庙')

  await dialog().getByRole('button', { name: '再加一段' }).click()
  await page.waitForTimeout(300)
  await dialog().locator('#leg-city-1').selectOption('shenzhen')
  await dialog().locator('#leg-line-1').selectOption('11号线')
  await dialog().locator('#leg-from-1').fill('车公庙')
  await dialog().locator('#leg-to-1').fill('机场')

  const hint = await dialog().locator('text=取自下一段的上车站').first().textContent()
  if (!hint?.includes('车公庙')) throw new Error(`换乘站提示不对：${hint}`)

  await saveDialog()
  await page.waitForTimeout(800)

  const trip = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  const metro = trip.items.find((item) => item.mode === 'metro')
  if (!metro || metro.legs.length !== 2) throw new Error('两段线路没落库')
  if (metro.legs[0].transfer !== '车公庙')
    throw new Error(`第一段换乘站应为车公庙，实际 ${metro.legs[0].transfer}`)
  if (metro.legs[1].from !== '车公庙') throw new Error('第二段上车站不对')

  const legCount = await page.locator('article .metro-leg').count()
  if (legCount < 2) throw new Error('票面没按段渲染')
})

// ---------- 5. 住宿 + 粘贴头图 ----------
await step('住宿：新增并粘贴头图', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/lodging`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '添加住宿' }).first().click()
  await page.waitForTimeout(500)
  await dialog().locator('#item-title').fill('测试酒店')
  await dialog().locator('#stay-in').fill('2027-05-01')
  await dialog().locator('#stay-out').fill('2027-05-03')
  await dialog().locator('#stay-price').fill('500')
  const b64 = SAMPLE_JPEG_B64
  await page.evaluate(async (data) => {
    const bin = atob(data)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'p.jpg', { type: 'image/jpeg' }))
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
    )
  }, b64)
  await page.waitForTimeout(500)
  const preview = await dialog().locator('img[src^="blob:"]').count()
  if (!preview) throw new Error('粘贴后没有预览')
  await saveDialog()
  await page.waitForTimeout(1200)
  const trip = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  const hotel = trip.items.find((i) => i.title === '测试酒店')
  if (!hotel?.photo) throw new Error('头图没落库')
  const img = await fetch(`${BASE}/api/trips/${tripId}/attachments/${hotel.photo}`)
  if (!img.ok) throw new Error('头图取不到')
})

// ---------- 6. 出行：挂地点 + 配图 ----------
await step('出行：挂地点并加配图', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/activity`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '添加安排' }).first().click()
  await page.waitForTimeout(500)
  await dialog().locator('#item-title').fill('测试小吃')
  await dialog().locator('#item-place').selectOption({ label: '测试机场' })
  await saveDialog()
  await page.waitForTimeout(800)
  const text = await page.locator('body').innerText()
  if (!text.includes('去 测试机场')) throw new Error('「去哪」没显示')
})

// ---------- 6b. 住宿在时间线上跨天：入住 / 续住 / 退房 ----------
await step('住宿跨天：入住、续住、退房三天各一条', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/lodging`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '添加住宿' }).first().click()
  await page.waitForTimeout(600)
  await dialog().locator('#item-title').fill('跨天酒店')
  await dialog().locator('#stay-in').fill('2027-05-01')
  await dialog().locator('#stay-out').fill('2027-05-03')
  await saveDialog()
  await page.waitForTimeout(1200)

  await page.goto(`${BASE}/#/trip/${tripId}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  const gutters = await page
    .locator('ol li > div:first-child')
    .evaluateAll((els) => els.map((el) => el.textContent.trim()).filter(Boolean))
  for (const label of ['入住', '续住', '退房']) {
    if (!gutters.includes(label))
      throw new Error(`时间线缺少「${label}」，实际 ${gutters.join(',')}`)
  }
})

// ---------- 5.5 住宿：改时间能保存（退房早于入住不该拦） ----------
await step('住宿：编辑已有条目（15:00 入住 / 12:00 退房）能保存', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/lodging`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  await page.locator("button[aria-label='编辑住宿']").first().click()
  await page.waitForTimeout(700)
  await setTime(dialog(), 'stay-in-time', 16, 30)
  await setTime(dialog(), 'stay-out-time', 11, 30)
  const save = dialog().getByRole('button', { name: '保存', exact: true })
  if (await save.isDisabled()) throw new Error('保存按钮被禁用')
  await save.click()
  await page.waitForTimeout(1200)
  if (await dialog().count()) throw new Error('保存后弹窗没关')
  const trip = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  const stay = trip.items.find((i) => i.title === '测试酒店')
  if (stay?.startTime !== '16:30' || stay?.endTime !== '11:30') {
    throw new Error(`时间没落库：${stay?.startTime} / ${stay?.endTime}`)
  }
})

// ---------- 6.5 记账：自动汇总 ----------
await step('记账：住宿+交通自动汇总，饼图/柱状图切换', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/ledger`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  const total = (await page.getByText('总支出').first().locator('..').innerText()).replace(
    /\s+/g,
    ' ',
  )
  if (!/¥1,680/.test(total)) throw new Error(`总支出不对：${total}`)
  if (!(await page.getByText('住宿').first().isVisible())) throw new Error('没有住宿汇总')
  if (!(await page.getByText('交通').first().isVisible())) throw new Error('没有交通汇总')
  await page.getByRole('tab', { name: '柱状图' }).click()
  await page.waitForTimeout(400)
  if (!(await page.getByText('住宿').first().isVisible())) throw new Error('柱状图没渲染')
  await page.getByRole('tab', { name: '饼图' }).click()
  await page.waitForTimeout(300)
})

// ---------- 7. 备忘 ----------
await step('备忘：新增一条', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/note`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '添加备忘' }).first().click()
  await page.waitForTimeout(600)
  await dialog().locator('#item-title').fill('带转换插头')
  await saveDialog()
  await page.waitForTimeout(1000)
  if (!(await page.getByText('带转换插头').first().isVisible())) throw new Error('备忘没出现')
})

// ---------- 8. 路线：新建行程（画布加节点） ----------
await step('路线：新建行程并加 3 个节点', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/graph`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '新建行程' }).first().click()
  await page.waitForTimeout(700)
  const palette = page.locator('[role="dialog"] .palette-item')
  const n = await palette.count()
  for (let i = 0; i < Math.min(3, n); i += 1) {
    await palette.nth(0).click()
    await page.waitForTimeout(300)
  }
  const nodes = await page.locator('[role="dialog"] [data-node]').count()
  if (nodes < 1) throw new Error('画布上没有节点')
  await page.getByRole('button', { name: '保存行程' }).click()
  await page.waitForTimeout(1500)
  const trip = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  if (!(trip.trip.journeys || []).length) throw new Error('行程没保存')
})

// ---------- 9. 导出 ----------
await step('导出 ZIP', async () => {
  const res = await fetch(`${BASE}/api/export`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (!res.ok || buf.length < 200) throw new Error(`导出失败 ${res.status}`)
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error('不是 ZIP')
})

// ---------- 10. 深色 + 手机 ----------
await step('深色与手机视口', async () => {
  await page.getByRole('button', { name: /切换/ }).first().click()
  await page.waitForTimeout(600)
  const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  if (!dark) throw new Error('深色没切过去')
  await page.getByRole('button', { name: /切换/ }).first().click()
  await page.waitForTimeout(400)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(600)
  await page.goto(`${BASE}/#/trip/${tripId}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  if (!(await page.getByRole('button', { name: '添加子项' }).isVisible()))
    throw new Error('手机端渲染异常')
})

const ignorable = failed.filter((line) => !/favicon/.test(line))
const realErrors = errors.filter(
  (line) => !/favicon\.ico/.test(line) && !/Failed to load resource/.test(line),
)
log('控制台无报错', realErrors.length === 0, realErrors.slice(0, 2).join(' | '))
log('没有失败请求', ignorable.length === 0, ignorable.slice(0, 3).join(' | '))
await browser.close()

// 清理
await fetch(`${BASE}/api/trips/${tripId}`, { method: 'DELETE' })
const fails = results.filter((r) => !r.ok)
console.log(`\n${results.length - fails.length}/${results.length} 通过`)
process.exit(fails.length ? 1 : 0)
