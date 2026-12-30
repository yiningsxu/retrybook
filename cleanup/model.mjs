import { statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const path = fileURLToPath(new URL('./models/finetuned_e.onnx', import.meta.url))
export const url =
  'https://huggingface.co/guoguo27/handwriting-segmenter/resolve/5b35de75b65da89fddc62e177b002f35b3b1f620/finetuned_e.onnx'
export const sha = 'e396488615dff875476934b2d43c94ecc1d1545ad608e67be79bf8ef9d0b0087'
export const size = 176174239

// Presence check only; the actual model bytes are authenticated before each inference.
export function cleanupReady() {
  try {
    const stat = statSync(path)
    return stat.isFile() && stat.size === size
  } catch {
    return false
  }
}
