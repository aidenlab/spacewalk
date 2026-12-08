import { findCompanionEntry, companionLoadPlan } from './companionCatalog.js'
import { presentResourceError } from '../widgets/presentResourceError.js'

const NOTICE_DURATION_MS = 6000

/**
 * The companion offer: after a fresh CNDB load the person started, offer the
 * subcompartment BED and the simulated contact map of its physical-modeling
 * annotation, or load them at once when Load companions automatically is on.
 * Full app only: it drives IGV and Juicebox. Callers decide what counts as a
 * fresh load; session restore, a Share URL, a group change and a Room never
 * call it. See development-notes/cndb-companion-offer.md.
 */
class CompanionOffer {

    constructor({ igvPanel, juiceboxPanel, loadCompanionsAutomatically, fetchGroups, root = document.body }) {
        this.igvPanel = igvPanel
        this.juiceboxPanel = juiceboxPanel
        this.loadCompanionsAutomatically = loadCompanionsAutomatically
        this.fetchGroups = fetchGroups
        this.root = root

        // Bumped on every fresh load, so a slow manifest fetch or an open
        // panel for an earlier CNDB never acts after a newer load.
        this.generation = 0
    }

    // Call after a fresh load succeeded. Never rejects.
    async afterFreshLoad(fileOrPath) {

        const generation = ++this.generation
        this.modal?.hide()

        let groups
        try {
            groups = await this.fetchGroups()
        } catch (error) {
            console.warn('Companion offer: could not read the Load From List manifest:', error)
            return
        }

        const entry = findCompanionEntry(groups, fileOrPath)
        if (undefined === entry) {
            return
        }

        // IGV follows the load (genome swap, locus) on its own. Let that settle
        // before reading its tracks or adding one: a genome swap removes tracks.
        await this.igvPanel.pendingEnsembleFollow

        if (generation !== this.generation) {
            return
        }

        const plan = companionLoadPlan(entry, this.whatIsShowing())
        if (!plan.offer) {
            return
        }

        if (this.loadCompanionsAutomatically.get()) {
            const loaded = await this.load(entry, plan)
            this.showNotice(entry, loaded)
        } else {
            this.showPanel(entry, plan, generation)
        }
    }

    whatIsShowing() {
        const hicBrowser = this.juiceboxPanel.browser
        const igvBrowser = this.igvPanel.browser
        return {
            hicURL: hicBrowser?.dataset?.url,
            juiceboxTrackURLs: (hicBrowser?.trackPairs ?? []).map(pair => pair.x?.track?.config?.url),
            igvTrackURLs: (igvBrowser?.tracks ?? []).map(track => track.config?.url)
        }
    }

    // The map first, replacing any map in Juicebox; then the BED into Juicebox
    // (it needs a map) and IGV. Each failure is reported on its own and stops
    // nothing else. Resolves to the names of what loaded.
    async load(entry, plan) {

        const { bed, hic } = entry.companions
        const loaded = []

        if (plan.hic) {
            // loadHicFile reports its own failure.
            await this.juiceboxPanel.loadHicFile(hic, simulatedMapName(entry))
            if (hic === this.juiceboxPanel.browser?.dataset?.url) {
                loaded.push('the simulated contact map')
            }
        }

        const hicBrowser = this.juiceboxPanel.browser
        if (plan.juiceboxBed && hicBrowser?.dataset) {
            try {
                await hicBrowser.loadTracksOrThrow([ { url: bed, name: subcompartmentsName(entry) } ])
            } catch (error) {
                presentResourceError(error, { what: 'the subcompartments in Juicebox', url: bed })
            }
        }

        if (plan.igvBed) {
            try {
                this.igvPanel.present()
                await this.igvPanel.browser.loadTrackList([ { url: bed, name: subcompartmentsName(entry), type: 'annotation', format: 'bed' } ])
                loaded.push('the subcompartments')
            } catch (error) {
                presentResourceError(error, { what: 'the subcompartments in IGV', url: bed })
            }
        }

        return loaded
    }

    showPanel(entry, plan, generation) {

        this.modalElement ??= this.createModalElement()
        this.modal ??= new bootstrap.Modal(this.modalElement)

        const element = this.modalElement
        element.querySelector('.modal-title').textContent = `Companions available — ${ entry.biosample } (${ entry.annotation })`
        element.querySelector('.spacewalk-companion-replaces').hidden = !(plan.hic && this.juiceboxPanel.browser?.dataset)
        element.querySelector('input[type="checkbox"]').checked = false

        this.pending = { entry, plan, generation }
        this.modal.show()
    }

    async accept() {
        const { pending } = this
        this.pending = undefined
        this.modal.hide()

        if (undefined === pending || pending.generation !== this.generation) {
            return
        }

        // The checkbox counts only together with Load.
        if (this.modalElement.querySelector('input[type="checkbox"]').checked) {
            this.loadCompanionsAutomatically.set(true)
        }

        await this.load(pending.entry, pending.plan)
    }

    createModalElement() {

        const html =
            `<div class="modal fade spacewalk-companion-offer" tabindex="-1">
                <div class="modal-dialog">
                    <div class="modal-content">
                        <div class="modal-header">
                            <div class="modal-title"></div>
                            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                        </div>
                        <div class="modal-body">
                            <ul>
                                <li>Subcompartments (BED) <span class="spacewalk-companion-destination">→ IGV and Juicebox</span></li>
                                <li>Simulated contact map (.hic) <span class="spacewalk-companion-destination">→ Juicebox</span></li>
                            </ul>
                            <p class="spacewalk-companion-replaces" hidden>This replaces the contact map in Juicebox.</p>
                            <div class="form-check">
                                <input class="form-check-input" type="checkbox" id="spacewalk-companion-offer-always">
                                <label class="form-check-label" for="spacewalk-companion-offer-always">Always load companions</label>
                            </div>
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Not now</button>
                            <button type="button" class="btn btn-secondary spacewalk-companion-load">Load</button>
                        </div>
                    </div>
                </div>
            </div>`

        const element = document.createRange().createContextualFragment(html).firstElementChild
        this.root.appendChild(element)

        element.querySelector('.spacewalk-companion-load').addEventListener('click', () => this.accept())
        element.addEventListener('hidden.bs.modal', () => { this.pending = undefined })

        return element
    }

    // Brief and non-blocking: says why IGV and Juicebox changed.
    showNotice(entry, loaded) {

        if (0 === loaded.length) {
            return
        }

        this.noticeElement ??= this.createNoticeElement()
        this.noticeElement.textContent = `Loaded ${ loaded.join(' and ') } of ${ entry.biosample } (${ entry.annotation }).`
        this.noticeElement.classList.add('spacewalk-companion-notice-visible')

        clearTimeout(this.noticeTimer)
        this.noticeTimer = setTimeout(() => this.noticeElement.classList.remove('spacewalk-companion-notice-visible'), NOTICE_DURATION_MS)
    }

    createNoticeElement() {
        const element = document.createElement('div')
        element.className = 'spacewalk-companion-notice'
        element.setAttribute('role', 'status')
        element.setAttribute('aria-live', 'polite')
        this.root.appendChild(element)
        return element
    }
}

function subcompartmentsName({ biosample }) {
    return `${ biosample } subcompartments`
}

function simulatedMapName({ biosample }) {
    return `${ biosample } simulated contact map`
}

export default CompanionOffer
