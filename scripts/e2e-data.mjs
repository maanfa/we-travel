import { chromium } from 'playwright-core'

const PORT = Number(process.env.WT_PORT || 7802)
const BASE = `http://127.0.0.1:${PORT}`
const LAN_HOST = process.env.WT_LAN_HOST || '192.168.31.7'
const REAL_PORT = Number(process.env.WT_REAL_PORT || 7801)
const LAN = `http://${LAN_HOST}:${REAL_PORT}`
const SAMPLE_JPEG =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAwAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDlKKKK9s9UKK1NE0HUtb87+y7bz/J27/3irjOcfeI9DWn/AMIH4k/6Bv8A5Hj/APiq56mLw9OXLOok+zaGot7I5iiun/4QPxJ/0Df/ACPH/wDFVma3oOpaJ5P9qW3kedu2fvFbOMZ+6T6iini8PUlywqJvsmgcWt0ZdFFFdAgooooA9O+Cv/MZ/wC2P/tSvTq8x+Cv/MZ/7Y/+1K9Or89zz/fqny/JHVT+FBXmPxq/5g3/AG2/9p16dXmPxq/5g3/bb/2nRkf+/U/n+TCp8LPMaKKK/QjlCiiigDU0TXtS0Tzv7LufI87bv/dq2cZx94H1Naf/AAnniT/oJf8AkCP/AOJrmKK56mEw9SXNOmm+7SGpNbM6f/hPPEn/AEEv/IEf/wATWZrevalrfk/2pc+f5O7Z+7VcZxn7oHoKy6KKeEw9OXNCmk+6SByb3YUUUV0CP//Z'
const results = []
const log = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}
async function step(name, fn) {
  try {
    await fn()
    log(name, true)
  } catch (e) {
    log(name, false, e.message.split('\n')[0].slice(0, 130))
  }
}

const created = await (
  await fetch(`${BASE}/api/trips`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'E2E 第二轮', startDate: '2027-06-01', endDate: '2027-06-02' }),
  })
).json()
const tripId = created.trip.id

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const dialog = () => page.locator('[role="dialog"]')
const saveDialog = async () => {
  await dialog().getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(1100)
}

// 1. 编辑与删除条目
await step('条目编辑后落库、删除生效', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '添加子项' }).first().click()
  await page.waitForTimeout(500)
  await dialog().locator('#item-title').fill('待改名')
  await saveDialog()
  await page.waitForTimeout(800)

  const row = page.locator('li').filter({ hasText: '待改名' }).first()
  await row.hover()
  await row.locator("button[aria-label='编辑子项']").click()
  await page.waitForTimeout(600)
  await dialog().locator('#item-title').fill('改好名了')
  await saveDialog()
  await page.waitForTimeout(1000)
  if (!(await page.getByText('改好名了').first().isVisible())) throw new Error('改名没生效')

  const row2 = page.locator('li').filter({ hasText: '改好名了' }).first()
  await row2.hover()
  await row2.locator("button[aria-label='删除子项']").click()
  await page.waitForTimeout(600)
  await page.locator('[role="dialog"]').getByRole('button', { name: '删除', exact: true }).click()
  await page.waitForTimeout(1200)
  const trip = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  if (trip.items.some((i) => i.title === '改好名了')) throw new Error('删除没生效')
})

// 2. 出行配图上传 + 删除
await step('出行配图：上传两张、删一张', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/activity`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '添加安排' }).first().click()
  await page.waitForTimeout(600)
  await dialog().locator('#item-title').fill('配图测试')
  const b64 = SAMPLE_JPEG
  await page.evaluate(async (data) => {
    const bin = atob(data)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'a.jpg', { type: 'image/jpeg' }))
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
    )
  }, b64)
  await page.waitForTimeout(400)
  await saveDialog()
  await page.waitForTimeout(1500)

  const trip = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  const act = trip.items.find((i) => i.title === '配图测试')
  if (!act?.photos?.length) throw new Error('配图没落库')

  const row = page.locator('li').filter({ hasText: '配图测试' }).first()
  await row.hover()
  await row.locator("button[aria-label='删除这张配图']").first().click({ force: true })
  await page.waitForTimeout(1500)
  const trip2 = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  const act2 = trip2.items.find((i) => i.title === '配图测试')
  if ((act2?.photos?.length ?? 0) !== 0) throw new Error('配图没删掉')
})

// 3. 城市封面粘贴
await step('城市：粘贴头图', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/place`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '城市', exact: true }).first().click()
  await page.waitForTimeout(500)
  await page.locator('#city-name').fill('封面城')
  const b64 = SAMPLE_JPEG
  await page.evaluate(async (data) => {
    const bin = atob(data)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'c.jpg', { type: 'image/jpeg' }))
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
    )
  }, b64)
  await page.waitForTimeout(400)
  await dialog().getByRole('button', { name: '创建城市' }).click()
  await page.waitForTimeout(1600)
  const trip = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  const city = (trip.trip.cities || []).find((c) => c.name === '封面城')
  if (!city?.photo) throw new Error('城市封面没落库')
})

// 3b. 城市可编辑（改名）+ 卡片聚焦粘贴换图
await step('城市：点名字进编辑、改名落库', async () => {
  await page.goto(`${BASE}/#/trip/${tripId}/place`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '编辑城市 封面城' }).click()
  await page.waitForTimeout(600)
  if ((await page.locator('#city-name').inputValue()) !== '封面城')
    throw new Error('编辑弹窗没带出原名')
  await page.locator('#city-name').fill('换名城')
  await page.locator('[role="dialog"]').getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(1400)
  const trip = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  if (!(trip.trip.cities || []).some((c) => c.name === '换名城')) throw new Error('改名没落库')
})

await step('城市卡片聚焦后粘贴换图', async () => {
  const card = page.locator('article').filter({ hasText: '换名城' }).first()
  await card.click({ position: { x: 400, y: 40 } })
  await page.waitForTimeout(300)
  await page.evaluate(async (data) => {
    const bin = atob(data)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'c.jpg', { type: 'image/jpeg' }))
    document.activeElement.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
    )
  }, SAMPLE_JPEG)
  await page.waitForTimeout(1600)
  const trip = await (await fetch(`${BASE}/api/trips/${tripId}`)).json()
  const city = (trip.trip.cities || []).find((c) => c.name === '换名城')
  if (!city?.photo) throw new Error('卡片粘贴没落到服务端')
})

// 4. 只读配对（走局域网地址，服务端应要求 token）
await step('只读：局域网无 token 拒绝、带 token 放行、写操作 403', async () => {
  const anon = await fetch(`${LAN}/api/trips`)
  const token = (await (await fetch(`http://127.0.0.1:${REAL_PORT}/api/pair`)).json()).token
  const withToken = await fetch(`${LAN}/api/trips`, { headers: { 'x-wetravel-token': token } })
  const write = await fetch(`${LAN}/api/trips`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-wetravel-token': token },
    body: JSON.stringify({ title: '不该写进去' }),
  })
  if (anon.status !== 401) throw new Error(`匿名 GET 应为 401，实际 ${anon.status}`)
  if (withToken.status !== 200) throw new Error(`带 token GET 应为 200，实际 ${withToken.status}`)
  if (write.status !== 403) throw new Error(`写入应为 403，实际 ${write.status}`)
})

// 5. ZIP 往返（导出再导入，ID 会加副本）
await step('ZIP 往返：导出后能重新导入', async () => {
  const res = await fetch(`${BASE}/api/export`)
  const buf = Buffer.from(await res.arrayBuffer())
  const form = new FormData()
  form.append('file', new Blob([buf], { type: 'application/zip' }), 'archive.zip')
  const imported = await fetch(`${BASE}/api/import`, { method: 'POST', body: form })
  if (!imported.ok) throw new Error(`导入失败 ${imported.status}`)
})

await browser.close()
await fetch(`${BASE}/api/trips/${tripId}`, { method: 'DELETE' })
// 清掉导入产生的副本
const all = await (await fetch(`${BASE}/api/trips`)).json()
for (const t of all.trips.filter((x) => /副本|E2E/.test(x.title))) {
  await fetch(`${BASE}/api/trips/${t.id}`, { method: 'DELETE' })
}
const fails = results.filter((r) => !r.ok)
console.log(`\n${results.length - fails.length}/${results.length} 通过`)
process.exit(fails.length ? 1 : 0)
