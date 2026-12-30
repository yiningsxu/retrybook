export default {
  server: { proxy: { '/api': 'http://127.0.0.1:3860' } },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 750,
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'textbooks', test: /[\\/]src[\\/](?:lexicon|textbooks)\.json$/ }] },
      },
    },
  },
}
