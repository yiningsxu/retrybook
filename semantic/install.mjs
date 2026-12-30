// For a new deployment, run this once as an administrator. No runtime downloads.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
const dir = fileURLToPath(new URL('./models/', import.meta.url))
mkdirSync(dir, { recursive: true })
const base =
  'https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781/'
const rankBase =
  'https://huggingface.co/Xenova/bge-reranker-base/resolve/280bcc27a84e0b898c251e06fddb25171bd9b101/'
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
for (const [relative, name, expected, origin = base] of [
  ['onnx/model.onnx', 'bge.onnx', '69a0b846f4f116b5e6aabf9546ea6754d02264f3211a13a1bd69b31b8040749a'],
  ['vocab.txt', 'vocab.txt', '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c'],
  [
    'onnx/model_int8.onnx',
    'rerank.onnx',
    '2059d8ef0b6e935b4845e11b38c9af9e9e2e7b91f69fc99efe03254e0a7da8d3',
    rankBase,
  ],
  [
    'tokenizer.json',
    'rerank-tokenizer.json',
    '48564c5c7d3fa64d85d95e65414a542385f88b0f128fd8d4163fd7a57f2be05c',
    rankBase,
  ],
]) {
  if (origin === rankBase && process.argv.includes('--base-only')) continue
  const target = dir + name
  if (!existsSync(target) || sha(target) !== expected) {
    if (process.argv.includes('--verify') || existsSync(target))
      throw new Error('缺少对应模型或校验不符，请检查文件 ' + name)
    execFileSync(
      'curl',
      [
        '-fLsS',
        '--proto',
        '=https',
        '--max-time',
        '900',
        '--retry',
        '2',
        origin + relative,
        '-o',
        target + '.partial',
      ],
      { stdio: 'inherit' },
    )
    if (sha(target + '.partial') !== expected) throw new Error('校验失败 ' + name)
    renameSync(target + '.partial', target)
  }
  console.log('校验通过', name)
}
