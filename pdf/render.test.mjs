import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { renderPaper } from './render.mjs'

const geometry =
  'data:image/png;base64,' +
  readFileSync(new URL('../ocr/fixtures/geometry.png', import.meta.url)).toString('base64')
const questions = [
  {
    subject: '数学',
    type: '计算题',
    content: '先化简，再求值。已知 $a=-2$，求 $3(a+1)^2-2a(a-1)$ 的值。',
    answer: '$-9$',
    solution: '展开得 $a^2+8a+3$。代入 $a=-2$，得 $4-16+3=-9$。',
    tags: ['整式的乘法'],
    reasons: ['正负号错误'],
  },
  {
    subject: '数学',
    type: '解答题',
    content: '解方程，并检验所得的根是否符合原方程。\n$$\\frac{x+1}{x-2}=2$$',
    answer: '$x=5$',
    solution: '当 $x\\ne 2$ 时，两边同乘 $x-2$，得 $x+1=2x-4$，解得 $x=5$。代入原式检验成立。',
    tags: ['分式方程'],
    reasons: ['忽略限制条件'],
  },
  {
    subject: '数学',
    type: '几何题',
    practiceImage: geometry,
    content: 'HIDDEN_IMAGE_CAPTION',
    display: 'image',
    answer: '$AB=5$',
    solution: '由勾股定理，$AB=\\sqrt{AC^2+BC^2}=\\sqrt{3^2+4^2}=5$。',
    tags: ['勾股定理'],
    reasons: ['解题方法选择错误'],
  },
  {
    subject: '英语',
    type: '填空题',
    content:
      '用括号内所给单词的适当形式填空。\nMy sister __________ (read) two English novels since September.',
    answer: 'has read',
    solution:
      'since September 表示从过去持续到现在的时间段。主语 My sister 为第三人称单数，用 has 加过去分词。',
    tags: ['现在完成时'],
    reasons: ['知识点遗忘'],
  },
  {
    subject: '物理',
    type: '计算题',
    content: '一辆自行车沿平直道路匀速行驶，3 分钟通过 900 米。求它的速度，单位为米每秒。',
    answer: '$5\\,\\mathrm{m/s}$',
    solution:
      '时间 $t=3\\times60=180\\,\\mathrm{s}$，速度 $v=\\frac{s}{t}=\\frac{900}{180}=5\\,\\mathrm{m/s}$。',
    tags: ['速度'],
    reasons: ['单位换算错误'],
  },
  {
    subject: '数学',
    type: '应用题',
    content: '某长方形花圃的长比宽多 3 米，面积是 40 平方米。列方程求花圃的长和宽。',
    answer: '长 8 米，宽 5 米。',
    solution: '设宽为 $x$ 米，则 $x(x+3)=40$，即 $(x-5)(x+8)=0$。因为 $x>0$，舍去负根。',
    tags: ['一元二次方程'],
    reasons: ['审题不完整'],
  },
  {
    subject: '英语',
    type: '句型转换',
    content: '把句子改为被动语态，保留时间信息。\nThe students planted ten trees last Sunday.',
    answer: 'Ten trees were planted by the students last Sunday.',
    solution: '新主语为复数 ten trees，原句为一般过去时，所以用 were planted。',
    tags: ['一般过去时的被动语态'],
    reasons: ['书写或表达不规范'],
  },
  {
    subject: '数学',
    type: '解答题',
    content: '一次函数的图像经过两点 $A(1,3)$、$B(-1,-5)$，求函数表达式。',
    answer: '$y=4x-1$',
    solution: '设 $y=kx+b$。代入得 $k+b=3$，$-k+b=-5$。两式相减得 $2k=8$，解得 $k=4$，$b=-1$。',
    tags: ['一次函数'],
    reasons: ['计算错误'],
  },
].map((q) => ({
  ...q,
  source: '单元测试',
  originalImage: 'NEVER_USE_RAW_PHOTO',
  wrongAnswer: 'HIDDEN_ERROR',
  reflection: 'PRIVATE_NOTE',
}))
const options = { title: '周末错题复习卷', space: 'medium' }
const compact = (text) => text.replace(/\s/g, '')
function extract(buffer) {
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-')
  const run = (tool, ...args) => execFileSync(tool, args, { input: buffer, encoding: 'utf8' })
  const info = run('pdfinfo', '-')
  assert.match(info, /Page size:\s+59[45.\d]+ x 84[12.\d]+ pts \(A4\)/)
  const pages = run('pdftotext', '-layout', '-', '-').split('\f').slice(0, -1).map(compact)
  assert.ok(pages.length)
  pages.forEach((text, i) => assert.ok(text.includes('第' + (i + 1) + '页/共' + pages.length + '页'), text))
  return pages
}
function save(buffer, file) {
  if (process.env.SHITI_WRITE_PDF_SAMPLES === '1') {
    const dir = new URL('./output/pdf/', import.meta.url)
    mkdirSync(dir, { recursive: true })
    writeFileSync(new URL(file, dir), buffer)
  }
}

test('学生卷为多页 A4，中文、英文、题图和数学字体完整且无答案或原始记录', async () => {
  const pdf = await renderPaper({ questions, options })
  const pages = extract(pdf)
  assert.ok(pages.length >= 2)
  const text = pages.join('')
  assert.match(text, /周末错题复习卷.*先化简.*解方程.*几何题.*Mysister.*自行车.*花圃/)
  assert.doesNotMatch(
    text,
    /答案|解析|勾股定理|单位换算错误|整式的乘法|单元测试|hasread|HIDDEN|PRIVATE|NEVER_USE|frac/,
  )
  assert.match(execFileSync('pdffonts', ['-'], { input: pdf, encoding: 'utf8' }), /KaTeX/)
  assert.match(
    execFileSync('pdfimages', ['-list', '-'], { input: pdf, encoding: 'utf8' }),
    /image\s+1200\s+570/,
  )
  save(pdf, '学生练习卷.pdf')
})

test('家长答案另起一页，顺序与学生卷一致，不携带原始照片与个人记录', async () => {
  const pdf = await renderPaper({ questions, options: { ...options, answers: true } })
  const pages = extract(pdf)
  const start = pages.findIndex((page) => page.includes('家长版'))
  assert.ok(start > 0)
  assert.doesNotMatch(pages.slice(0, start).join(''), /答案|易错提醒|解析|整式的乘法|hasread/)
  assert.match(
    pages.slice(start).join(''),
    /参考答案与解析.*整式的乘法.*分式方程.*勾股定理.*hasread.*单位换算错误.*一元二次方程/,
  )
  assert.doesNotMatch(pages.join(''), /HIDDEN|PRIVATE|NEVER_USE/)
  save(pdf, '含家长答案页.pdf')
})

test('显式打开来源及标签，兼容行内公式，纯文本标签无法执行', async () => {
  const q = { ...questions[0], content: '解方程 \\(2x=8\\)。<script>abc</script> $\\badMath$' }
  const pdf = await renderPaper({
    questions: [q],
    options: { showSource: true, showTags: true, answers: 'false' },
  })
  const text = extract(pdf).join('')
  assert.match(text, /单元测试.*整式的乘法.*解方程.*<script>abc<\/script>.*badMath/)
  assert.doesNotMatch(text, /家长版|参考答案|\\\(/)
})

test('拒绝空卷、仅有原图的题目、外链和 SVG', async () => {
  await assert.rejects(renderPaper({ questions: [] }), /选择题目/)
  await assert.rejects(renderPaper({ questions: [{ originalImage: geometry }] }), /空白题图/)
  for (const practiceImage of [
    'https://example.invalid/no.png',
    'data:image/svg+xml;base64,AAAA',
    'data:image/png;base64,AAAA',
  ]) {
    await assert.rejects(renderPaper({ questions: [{ practiceImage }] }), /格式无效/)
  }
})

test('超出题量或公式长度限制时，在启动浏览器前提示分卷', async () => {
  await assert.rejects(renderPaper({ questions: Array(101).fill(questions[0]) }), /100 题/)
  await assert.rejects(renderPaper({ questions: [{ content: '$' + 'a'.repeat(2001) + '$' }] }), /公式过长/)
})

test('独立家长卷可仅提交答案字段，第一页直接开始，无题图、原题和空白页', async () => {
  const onlyAnswers = questions.map(({ subject, type, answer, solution, tags, reasons }) => ({
    subject,
    type,
    answer,
    solution,
    tags,
    reasons,
  }))
  onlyAnswers.push({ ...questions[2], answer: '' })
  const pdf = await renderPaper({ questions: onlyAnswers, options: { ...options, variant: 'parent' } })
  const pages = extract(pdf)
  assert.match(pages[0], /家长版.*参考答案与解析.*整式的乘法/)
  for (const text of pages) assert.match(text, /答案.*易错提醒/)
  assert.match(pages.join(''), /分式方程.*勾股定理.*hasread.*单位换算错误.*一元二次方程.*未填写/)
  assert.doesNotMatch(pages.join(''), /学生版|姓名|先化简|自行车|PRIVATE|NEVER_USE|HIDDEN/)
  assert.doesNotMatch(
    execFileSync('pdfimages', ['-list', '-'], { input: pdf, encoding: 'utf8' }),
    /\bimage\s+\d+\s+\d+/,
  )
})

test('显式学生版覆盖历史答案开关，未知版本拒绝输出', async () => {
  const pdf = await renderPaper({ questions: [questions[0]], options: { variant: 'student', answers: true } })
  const text = extract(pdf).join('')
  assert.match(text, /学生版.*先化简/)
  assert.doesNotMatch(text, /家长版|答案|解析|整式的乘法|正负号错误/)
  await assert.rejects(renderPaper({ questions, options: { variant: 'unknown', answers: true } }), /试卷版本/)
})

test('显式合订版严格隔开学生题面和家长答案', async () => {
  const pdf = await renderPaper({ questions: [questions[3]], options: { variant: 'combined' } })
  const [front, key, ...extra] = extract(pdf)
  assert.equal(extra.length, 0)
  assert.match(front, /学生版.*Mysister/)
  assert.doesNotMatch(front, /hasread|现在完成时|知识点遗忘|答案/)
  assert.match(key, /家长版.*hasread.*现在完成时/)
})
