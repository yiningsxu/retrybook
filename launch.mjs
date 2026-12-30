// Desktop launcher. Always keep the local origin stable so IndexedDB and cookies remain available.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const url = 'http://127.0.0.1:3860/'
async function ready() {
  try {
    const r = await fetch(url + 'api/health', { signal: AbortSignal.timeout(1200), redirect: 'error' })
    if (r.ok && (await r.json()).app === 'shiti') return true
  } catch {}
  return false
}
if (!(await ready())) {
  if (!existsSync('dist/index.html') || !existsSync('node_modules/playwright-core')) {
    console.error('请按《部署说明》先安装运行环境并构建项目。')
    process.exit(1)
  }
  const child = spawn(process.execPath, ['server.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, HOST: '127.0.0.1', PORT: '3860', SHITI_HOSTNAME: '', SHITI_SECURE_COOKIE: '0' },
  })
  for (let i = 0; i < 50 && !(await ready()); i++) {
    if (child.exitCode !== null) break
    await wait(150)
  }
  if (!(await ready())) {
    child.kill()
    console.error('拾题未能启动，请检查上面的错误和 3860 端口是否被占用。')
    process.exit(1)
  }
  console.log('使用期间请保留此窗口。按 Ctrl+C 可以停止服务。')
}
console.log('浏览器访问 ' + url)
if (process.env.SHITI_NO_OPEN !== '1') {
  const [program, ...args] =
    process.platform === 'win32'
      ? ['rundll32.exe', 'url.dll,FileProtocolHandler']
      : process.platform === 'darwin'
        ? ['/usr/bin/open']
        : ['xdg-open']
  const browser = spawn(program, [...args, url], { stdio: 'ignore' })
  browser.on('error', () => console.log('请将上面的地址复制到浏览器。'))
}
