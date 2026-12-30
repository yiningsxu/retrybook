// Only suggest a formula if it appears isolated. The caller always keeps the original OCR output.
import { formulaReady, recognizeFormula, mathMarkup } from './index.mjs'
const han = /[\u3400-\u9fff]/
function likelyFormula(text, lines) {
  if (!text || text.length > 175 || lines.length > 4 || han.test(text)) return false
  const words = text.replace(/(?:sin|cos|tan|log|lim|ln|sqrt|frac)/gi, '')
  if (/[a-z]{3,}/i.test(words) || /[？?！!。，:：]/.test(text)) return false
  if (!/[\dxyz]/i.test(text)) return false
  if (!/[\dxyz][\s\S]*[\dxyz]/i.test(text) && !/[√²³^]/.test(text)) return false
  // Stacked fractions are frequently detected as two separate digit runs.
  const stacked =
    lines.length === 2 && lines[0].bottom < lines[1].top && lines[1].top - lines[0].bottom < 0.25
  return stacked || /[+\-−×÷*/=±√^²³≠<>≤≥|]/.test(text)
}
export function formulaRegion(ocr) {
  const lines = ocr?.lines
  if (!ocr?.text || !Array.isArray(lines) || !lines.length || lines.length > 8) return null
  if (/如图|下图|坐标系|几何|直角边|三角形|表格|图象|函数图像|解答过程|横线处|参考答案/.test(ocr.text))
    return null
  const first = lines.findLastIndex((l) => han.test(l.text)) + 1
  const prefix = ocr.text.split('\n').slice(0, first).join('\n')
  if (
    first &&
    (!/方程|计算|化简|下列|分式|函数|求值|因式|分解|根式|不等式|求解|算式|表达式|平方根/.test(prefix) ||
      first >= lines.length)
  )
    return null
  const rest = lines.slice(first)
  const text = rest.map((l) => l.text).join('\n')
  if (!likelyFormula(text, rest)) return null
  if (
    rest.some(
      (l) =>
        !Number.isFinite(l.top) ||
        !Number.isFinite(l.bottom) ||
        l.top < 0 ||
        l.bottom > 1 ||
        l.bottom <= l.top,
    )
  )
    return null
  if (rest.length > 1 && rest.some((l, i) => i > 0 && l.top - rest[i - 1].bottom > 0.26)) return null
  const boundary = first ? lines[first - 1].bottom : 0
  if (first && (!Number.isFinite(boundary) || boundary + 0.012 > rest[0].top)) return null
  return { prefix, top: first ? (boundary + rest[0].top) / 2 : 0 }
}
export async function autoFormula(buffer, ocr) {
  const region = formulaRegion(ocr)
  if (!region || !formulaReady()) return null
  try {
    const result = await recognizeFormula(buffer, region.top)
    const latex = result.text.slice(1, -1)
    const existing = ocr.text.slice(region.prefix.length).trim()
    if (
      existing === result.text ||
      mathMarkup(existing.replace(/^\$([^$]*)\$$/s, '$1')) === mathMarkup(latex)
    )
      return null
    if (!/[A-Za-z0-9]/.test(latex) || !/[+\-*/=^_<>|\\]/.test(latex)) return null
    return { ...result, text: (region.prefix ? region.prefix + '\n' : '') + result.text }
  } catch {
    // General OCR must continue even with a missing model or a malformed formula.
    return null
  }
}
