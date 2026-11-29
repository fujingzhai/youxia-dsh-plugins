// 与 DSH 的执行顺序一致：按提交顺序准备和结算，只有已获准并发的工具正文可以重叠。
export class DispatchQueue {
  constructor(maxParallel) {
    this.maxParallel = maxParallel
    this.active = new Set()
    // Bound results waiting for an earlier settlement, without spending body slots on them.
    this.pending = new Set()
    this.admission = Promise.resolve()
    this.committed = Promise.resolve()
  }

  submit(classify, start, finish, signal) {
    const admitted = this.admission.then(async () => {
      signal.throwIfAborted()
      while (this.active.size >= this.maxParallel) await Promise.race(this.active)
      while (this.pending.size >= this.maxParallel * 2) await Promise.race(this.pending)
      signal.throwIfAborted()
      const parallel = classify() === 'parallel'
      if (!parallel) await this.committed
      signal.throwIfAborted()
      // start 完成审批再返回，body 已开始，可以和下一项的准备重叠。
      const { body, prepared } = await start()
      const outcome = Promise.resolve(body).then(
        value => ({ ok: true, value }), reason => ({ ok: false, reason }),
      ).finally(() => this.active.delete(outcome))
      this.active.add(outcome)
      const settled = this.committed.then(async () => {
        const result = await outcome
        if (!result.ok) throw result.reason
        return finish(prepared, result.value)
      })
      const released = settled.then(() => {}, () => {}).finally(() => this.pending.delete(released))
      this.pending.add(released)
      this.committed = released
      return { settled, barrier: parallel ? undefined : released }
    })
    this.admission = admitted.then(slot => slot.barrier, () => {})
    return admitted.then(slot => slot.settled)
  }

  async drain() {
    await this.admission
    await this.committed
  }
}
