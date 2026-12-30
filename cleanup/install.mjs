// Run only during deployment. The application never downloads a model at inference time.
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { path, url, sha, size } from './model.mjs'

async function install(source) {
  await mkdir(dirname(path), { recursive: true })
  const tmp = path + '.partial-' + randomUUID()
  const hash = createHash('sha256')
  let received = 0
  try {
    const body = source
      ? createReadStream(source)
      : await fetch(url, { signal: AbortSignal.timeout(480000) }).then((r) => {
          if (!r.ok || !r.body) throw new Error('模型下载失败，HTTP ' + r.status)
          return r.body
        })
    await pipeline(
      body,
      async function* (chunks) {
        for await (const chunk of chunks) {
          received += chunk.length
          if (received > size) throw new Error('文件过大')
          hash.update(chunk)
          yield chunk
        }
      },
      createWriteStream(tmp, { flags: 'wx', mode: 0o600 }),
    )
    if (received !== size || hash.digest('hex') !== sha) throw new Error('权重与指定版本不一致，请重新获取。')
    await rename(tmp, path)
    console.log('手写分割模型已通过完整性校验并安装到 ' + path)
  } finally {
    await unlink(tmp).catch(() => {})
  }
}
await install(process.argv[2])
