'use strict'

const fs = require('fs')
const path = require('path')

function loadKnowledge(baseDir = path.join(__dirname, '..', 'knowledge')) {
  if (!fs.existsSync(baseDir)) return ''

  return fs.readdirSync(baseDir)
    .filter((name) => name.toLowerCase().endsWith('.md'))
    .sort()
    .map((name) => {
      const content = fs.readFileSync(path.join(baseDir, name), 'utf8').trim()
      return content ? `\n### ${name}\n${content}` : ''
    })
    .join('\n')
    .slice(0, 18000)
}

module.exports = { loadKnowledge }
