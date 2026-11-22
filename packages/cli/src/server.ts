import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Hono } from 'hono'
import { getConnInfo } from '@hono/node-server/conninfo'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import * as store from '@maanfa/wetravel-core'

const WEB_ROOT = fileURLToPath(new URL('../dist/web', import.meta.url))

const isLoopback = (address: string | undefined): boolean => {
  if (!address) return false
  const value = String(address).replace(/^::ffff:/, '')
  return value === '127.0.0.1' || value === '::1'
}

/** Buffer 的底层 ArrayBuffer 可能是 SharedArrayBuffer，复制一份交给 Hono 更稳。 */
const toBytes = (buffer: Uint8Array): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(buffer.byteLength)
  out.set(buffer)
  return out
}

const VIRTUAL_IFACE =
  /vEthernet|VMware|VirtualBox|Hyper-V|Docker|WSL|TAP|Tailscale|ZeroTier|Loopback/i

interface LanCandidate {
  name?: string
  address: string
  virtual?: boolean
}

/** 局域网里手机能用到的地址；虚拟网卡（Hyper-V / VMware / WSL）排在后面。 */
const lanCandidates = (): LanCandidate[] => {
  const found: LanCandidate[] = []
  for (const [name, nets] of Object.entries(os.networkInterfaces())) {
    for (const net of nets ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue
      if (net.address.startsWith('169.254.')) continue
      found.push({ name, address: net.address, virtual: VIRTUAL_IFACE.test(name) })
    }
  }
  found.sort((a, b) => Number(a.virtual) - Number(b.virtual))
  return found
}

export interface CreateAppOptions {
  dataDir: string
  port?: number
}

export function createApp({ dataDir, port = 7788 }: CreateAppOptions) {
  const app = new Hono()

  app.onError((error, c) => {
    console.error(`[wetravel] ${error?.message ?? error}`)
    return c.json({ error: error?.message ?? '服务器错误' }, 500)
  })

  // 本机（桌面浏览器）拥有全部权限；局域网来的请求只读，且要带扫码得到的 token。
  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/health') return next()
    const local = isLoopback(getConnInfo(c).remote?.address)
    if (local) return next()
    if (c.req.method !== 'GET') {
      return c.json({ error: '手机端只能查看，编辑请在电脑上操作' }, 403)
    }
    const token = c.req.header('x-wetravel-token') || c.req.query('k')
    if (!token || token !== (await store.getReadToken(dataDir))) {
      return c.json({ error: '这个链接已失效，请让电脑重新出示二维码' }, 401)
    }
    return next()
  })

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      dataDir,
      schemaVersion: store.SCHEMA_VERSION,
      // 前端靠这个判断服务端是不是旧进程（改过 core/server 就必须重启 serve）
      features: [
        'item-photo',
        'item-photos',
        'city-photo',
        'item-place',
        'item-orders',
        'item-fares',
        'item-backup',
      ],
      readOnly: !isLoopback(getConnInfo(c).remote?.address),
    }),
  )

  app.get('/api/trips', async (c) => c.json({ trips: await store.listTrips(dataDir) }))

  app.post('/api/trips', async (c) => {
    const trip = await store.createTrip(dataDir, await c.req.json())
    return c.json({ trip }, 201)
  })

  app.get('/api/trips/:id', async (c) => {
    const detail = await store.getTrip(dataDir, c.req.param('id'))
    return detail ? c.json(detail) : c.json({ error: '行程不存在' }, 404)
  })

  app.patch('/api/trips/:id', async (c) => {
    const trip = await store.updateTrip(dataDir, c.req.param('id'), await c.req.json())
    return trip ? c.json({ trip }) : c.json({ error: '行程不存在' }, 404)
  })

  app.delete('/api/trips/:id', async (c) => {
    await store.deleteTrip(dataDir, c.req.param('id'))
    return c.json({ ok: true })
  })

  app.post('/api/trips/:id/cities', async (c) => {
    const city = await store.addCity(dataDir, c.req.param('id'), await c.req.json())
    return city ? c.json({ city }, 201) : c.json({ error: '行程不存在' }, 404)
  })

  app.delete('/api/trips/:id/cities/:cityId', async (c) => {
    const result = await store.deleteCity(dataDir, c.req.param('id'), c.req.param('cityId'))
    return result ? c.json(result) : c.json({ error: '行程不存在' }, 404)
  })

  app.patch('/api/trips/:id/cities/:cityId', async (c) => {
    const city = await store.updateCity(
      dataDir,
      c.req.param('id'),
      c.req.param('cityId'),
      await c.req.json(),
    )
    return city ? c.json({ city }) : c.json({ error: '城市不存在' }, 404)
  })

  app.post('/api/trips/:id/cities/:cityId/photo', async (c) => {
    const type = c.req.header('content-type') || ''
    if (!type.startsWith('image/')) return c.json({ error: '只接受图片' }, 415)
    const buffer = Buffer.from(await c.req.arrayBuffer())
    if (!buffer.length) return c.json({ error: '图片是空的' }, 400)
    if (buffer.length > 4 * 1024 * 1024) return c.json({ error: '图片别超过 4MB' }, 413)
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'
    const city = await store.saveCityPhoto(
      dataDir,
      c.req.param('id'),
      c.req.param('cityId'),
      buffer,
      ext,
    )
    return city ? c.json({ city }) : c.json({ error: '城市不存在' }, 404)
  })

  app.post('/api/trips/:id/items/:itemId/photo', async (c) => {
    const type = c.req.header('content-type') || ''
    if (!type.startsWith('image/')) return c.json({ error: '只接受图片' }, 415)
    const buffer = Buffer.from(await c.req.arrayBuffer())
    if (!buffer.length) return c.json({ error: '图片是空的' }, 400)
    if (buffer.length > 4 * 1024 * 1024) return c.json({ error: '图片别超过 4MB' }, 413)
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'
    const item = await store.saveItemPhoto(
      dataDir,
      c.req.param('id'),
      c.req.param('itemId'),
      buffer,
      ext,
    )
    return item ? c.json({ item }) : c.json({ error: '子项不存在' }, 404)
  })

  app.post('/api/trips/:id/items/:itemId/photos', async (c) => {
    const type = c.req.header('content-type') || ''
    if (!type.startsWith('image/')) return c.json({ error: '只接受图片' }, 415)
    const buffer = Buffer.from(await c.req.arrayBuffer())
    if (!buffer.length) return c.json({ error: '图片是空的' }, 400)
    if (buffer.length > 4 * 1024 * 1024) return c.json({ error: '图片别超过 4MB' }, 413)
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'
    const result = await store.addItemPhotoFile(
      dataDir,
      c.req.param('id'),
      c.req.param('itemId'),
      buffer,
      ext,
    )
    if (!result) return c.json({ error: '子项不存在' }, 404)
    if (!result.photo) return c.json({ error: result.error || '放不下了' }, 409)
    return c.json({ item: result.item, photo: result.photo })
  })

  app.delete('/api/trips/:id/items/:itemId/photos/:name', async (c) => {
    const item = await store.removeItemPhotoFile(
      dataDir,
      c.req.param('id'),
      c.req.param('itemId'),
      c.req.param('name'),
    )
    return item ? c.json({ item }) : c.json({ error: '子项不存在' }, 404)
  })

  app.get('/api/trips/:id/attachments/:name', async (c) => {
    const file = await store.readAttachment(dataDir, c.req.param('id'), c.req.param('name'))
    if (!file) return c.notFound()
    const bytes = toBytes(file.buffer)
    return c.body(bytes, 200, {
      'content-type': file.type,
      'cache-control': 'private, max-age=86400',
    })
  })

  app.post('/api/trips/:id/items', async (c) => {
    const item = await store.addItem(dataDir, c.req.param('id'), await c.req.json())
    return item ? c.json({ item }, 201) : c.json({ error: '行程不存在' }, 404)
  })

  app.patch('/api/trips/:id/items/:itemId', async (c) => {
    const item = await store.updateItem(
      dataDir,
      c.req.param('id'),
      c.req.param('itemId'),
      await c.req.json(),
    )
    return item ? c.json({ item }) : c.json({ error: '日程不存在' }, 404)
  })

  app.delete('/api/trips/:id/items/:itemId', async (c) => {
    const removed = await store.deleteItem(dataDir, c.req.param('id'), c.req.param('itemId'))
    return removed ? c.json({ ok: true }) : c.json({ error: '日程不存在' }, 404)
  })

  app.get('/api/export', async (c) => {
    const trip = c.req.query('trip')
    const result = await store.exportTrips(dataDir, { tripIds: trip ? [trip] : undefined })
    const bytes = toBytes(result.buffer)
    return c.body(bytes, 200, {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${encodeURIComponent(result.filename)}"; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
      'x-trip-count': String(result.tripCount),
    })
  })

  app.post('/api/import', async (c) => {
    // 既接受裸 zip（前端用 application/zip 直传），也接受 multipart 表单（curl -F 顺手）
    let buffer: Buffer
    const contentType = c.req.header('content-type') || ''
    if (contentType.startsWith('multipart/form-data')) {
      const body = await c.req.parseBody()
      const file = Object.values(body).find((value): value is File => value instanceof File)
      buffer = file ? Buffer.from(await file.arrayBuffer()) : Buffer.alloc(0)
    } else {
      buffer = Buffer.from(await c.req.arrayBuffer())
    }
    if (!buffer.length) return c.json({ error: '没有收到文件' }, 400)
    if (buffer.length > 64 * 1024 * 1024) return c.json({ error: '压缩包太大（上限 64MB）' }, 413)
    const result = await store.importArchive(dataDir, buffer)
    return c.json(result, 201)
  })

  const pairPayload = async (token: string, serverPort: number) => {
    const candidates = lanCandidates()
    const hosts = (candidates.length ? candidates : [{ address: '127.0.0.1' }]).map((net) => ({
      host: net.address,
      url: `http://${net.address}:${serverPort}/?k=${token}`,
    }))
    return { token, port: serverPort, host: hosts[0]!.host, url: hosts[0]!.url, hosts }
  }

  app.get('/api/pair', async (c) => {
    if (!isLoopback(getConnInfo(c).remote?.address)) {
      return c.json({ error: '配对信息只能在电脑上查看' }, 403)
    }
    return c.json(await pairPayload(await store.getReadToken(dataDir), port))
  })

  app.post('/api/pair/rotate', async (c) => {
    if (!isLoopback(getConnInfo(c).remote?.address)) {
      return c.json({ error: '配对信息只能在电脑上修改' }, 403)
    }
    return c.json(await pairPayload(await store.rotateReadToken(dataDir), port))
  })

  if (fs.existsSync(path.join(WEB_ROOT, 'index.html'))) {
    app.use('/*', serveStatic({ root: WEB_ROOT }))
  } else {
    app.get('/', (c) => c.text('前端尚未构建。先在项目根目录执行 npm run build。'))
  }

  return app
}

export interface StartServerOptions extends CreateAppOptions {
  host?: string
}

export interface ServeInfo {
  port: number
  address?: { host: string; port: number } | string
}

export function startServer({
  dataDir,
  port = 7788,
  host = '0.0.0.0',
}: StartServerOptions): Promise<ServeInfo> {
  const app = createApp({ dataDir, port })
  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, port, hostname: host }, (info) =>
      resolve(info as ServeInfo),
    )
    server.on?.('error', reject)
  })
}
