// Load companions automatically: a personal setting, kept per browser under its
// own localStorage key. Not a viewer setting, so not in spacewalk-settings, and
// never written into a session or a Share URL. See cndb-companion-offer.md.
const KEY = 'spacewalk-load-companions-automatically'

class LoadCompanionsAutomatically {

    constructor(storage = globalThis.localStorage) {
        this.storage = storage
        this.listeners = new Set()
    }

    get() {
        try {
            return 'true' === this.storage?.getItem(KEY)
        } catch {
            return false
        }
    }

    set(on) {
        try {
            if (on) {
                this.storage?.setItem(KEY, 'true')
            } else {
                this.storage?.removeItem(KEY)
            }
        } catch (error) {
            console.warn('Could not store Load companions automatically:', error)
        }
        for (const listener of this.listeners) {
            listener(this.get())
        }
    }

    subscribe(listener) {
        this.listeners.add(listener)
    }
}

export default LoadCompanionsAutomatically
