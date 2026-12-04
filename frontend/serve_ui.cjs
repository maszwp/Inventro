const path = require('node:path')
const [modulePath, port = '5500'] = process.argv.slice(2)
const dist = path.join(__dirname, 'dist')
require(modulePath).start({
  host: '127.0.0.1',
  port: Number(port),
  root: dist,
  mount: [['/frontend/dist', dist]],
  watch: [dist],
  open: false,
})

