'use strict'

const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')
const path = require('node:path')

// Each line is a numbered request or reply. The store is private to the application.
class LocalStore {
  constructor(directory, dataDirectory, log) {
    this.requests = new Map()
    this.sequence = 0
    this.closed = false
    this.stopping = false
    this.ready = new Promise((resolve, reject) => {
      this.started = resolve
      this.failed = reject
    })
    this.child = spawn(path.join(directory, 'python.exe'), [
      '-I', '-B', '-u', path.join(directory, 'service.py'), dataDirectory,
    ], { cwd: directory, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const timer = setTimeout(() => {
      this.fail(new Error('The local database did not finish starting.'))
      this.close()
    }, 45000)
    this.ready.then(() => clearTimeout(timer), () => clearTimeout(timer))
    this.child.on('error', error => this.fail(error))
    this.child.stdin.on('error', error => this.fail(error))
    this.child.once('exit', code => {
      if (!this.stopping) log('Local store process exited (' + code + ').')
      this.fail(new Error('The local database has closed. Reopen Inventro.'))
    })
    this.child.stderr.setEncoding('utf8')
    this.child.stderr.on('data', log)
    createInterface({ input: this.child.stdout }).on('line', line => {
      try {
        const reply = JSON.parse(line)
        if (reply.ready) {
          this.started()
          return
        }
        const pending = this.requests.get(reply.id)
        if (!pending) return
        this.requests.delete(reply.id)
        pending.resolve(reply)
      } catch (error) {
        this.fail(error)
        this.close()
      }
    })
  }

  request(message) {
    if (this.closed) return Promise.reject(new Error('The local database is unavailable.'))
    const id = ++this.sequence
    return new Promise((resolve, reject) => {
      this.requests.set(id, { resolve, reject })
      this.child.stdin.write(JSON.stringify({ id, ...message }) + '\n', error => {
        if (error) this.fail(error)
      })
    })
  }

  fail(error) {
    this.closed = true
    this.failed(error)
    for (const pending of this.requests.values()) pending.reject(error)
    this.requests.clear()
  }

  close() {
    this.stopping = true
    // EOF lets SQLite finish requests already sent before the window closed.
    if (!this.child.stdin.destroyed) this.child.stdin.end()
  }
}

module.exports = LocalStore
