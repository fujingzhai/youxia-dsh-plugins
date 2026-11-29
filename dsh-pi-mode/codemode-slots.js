// FIFO admission. A release belongs to the actual worker/operation, not the caller's wait.
export class SlotPool {
  constructor(limit) {
    this.limit = limit
    this.running = 0
    this.waiters = new Set()
  }

  acquire(signal, waitMs, timeoutMessage) {
    signal.throwIfAborted()
    return new Promise((resolve, reject) => {
      let timer
      const cleanup = () => {
        this.waiters.delete(admit)
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
      }
      const abort = () => {
        cleanup()
        reject(signal.reason)
      }
      const admit = () => {
        cleanup()
        this.running++
        let released = false
        resolve(() => {
          if (released) return
          released = true
          this.running--
          this.pump()
        })
      }
      this.waiters.add(admit)
      signal.addEventListener('abort', abort, { once: true })
      if (Number.isFinite(waitMs)) timer = setTimeout(() => {
        cleanup()
        reject(new Error(timeoutMessage))
      }, Math.max(0, waitMs))
      this.pump()
    })
  }

  pump() {
    for (const next of this.waiters) {
      if (this.running >= this.limit) break
      next()
    }
  }
}
