/**
 * Browser binding of the Qoder model settings form.
 *
 * The host owns the settings namespace (its Loader entry id), so a renamed row
 * moves it. Registration must not wait for that answer: the UI binds to the
 * namespace this bundle's patch declares and asks the host only when the host
 * does not serve it. A host that never answers leaves the declared namespace
 * bound and the settings card reports the unavailable form, instead of removing
 * every Qoder contribution from the page.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { QODER_SETTINGS_NAMESPACE } from '../dsh/settings-contract.ts'
import type { QoderModelSettingsSection } from './credential-operations.ts'
import type { QoderRpcCaller } from './rpc-client.ts'
import { readQoderSettingsNamespace } from './settings-bootstrap.ts'
import type { ModelForm } from './settings-operations.ts'

/** A configuration form that can follow another namespace without remounting its readers. */
export interface ModelSettingsForm extends ModelForm {
  /** Follow another namespace's form and notify every subscriber. */
  rebind(form: ModelForm): void
  /** Stop following the current form. */
  dispose(): void
}

export function createModelSettingsForm(initial: ModelForm): ModelSettingsForm {
  const listeners = new Set<() => void>()
  const notify = (): void => {
    for (const listener of [...listeners]) listener()
  }
  let current = initial
  let stop = current.subscribe(notify)
  return {
    getSnapshot: () => current.getSnapshot(),
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: (field, value) => current.set(field, value),
    mutate: ops => current.mutate(ops),
    rebind(form: ModelForm): void {
      if (form === current) return
      stop()
      current = form
      stop = current.subscribe(notify)
      notify()
    },
    dispose(): void {
      stop()
      listeners.clear()
    },
  }
}

/**
 * Bind the model settings form of the declared namespace, then follow the host
 * namespace when the host does not serve the declared one.
 */
export function bindModelSettings(ctx: ClientContext, rpc: QoderRpcCaller): ModelSettingsForm {
  const form = createModelSettingsForm(ctx.configForms.get<QoderModelSettingsSection>(QODER_SETTINGS_NAMESPACE))
  ctx.effect(() => {
    const controller = new AbortController()
    let disposed = false
    let asked = false
    const follow = (): void => {
      if (disposed || asked || form.getSnapshot().status !== 'unavailable') return
      asked = true
      void readQoderSettingsNamespace(rpc, controller.signal).then(namespace => {
        if (disposed || namespace === undefined || namespace === QODER_SETTINGS_NAMESPACE) return
        form.rebind(ctx.configForms.get<QoderModelSettingsSection>(namespace))
      }, () => {
        // The declared namespace stays bound: the settings card reports the
        // unavailable form, and no host answer removes a registered slot.
      })
    }
    const unsubscribe = form.subscribe(follow)
    follow()
    return () => {
      disposed = true
      controller.abort()
      unsubscribe()
      form.dispose()
    }
  }, 'provider-qoder: settings namespace')
  return form
}
