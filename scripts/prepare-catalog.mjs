import { writeFileSync } from 'node:fs'

// Both files are private build inputs. Never replace a local catalog, even on a rebuild.
for (const [name, empty] of [['textbooks.json', '[]'], ['lexicon.json', '{}']]) {
  try {
    writeFileSync(new URL('../src/' + name, import.meta.url), empty + '\n', { flag: 'wx' })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
}
