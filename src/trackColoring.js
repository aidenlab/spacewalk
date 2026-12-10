import { readTrackFile, featuresPerExtent } from './trackFile.js'

/**
 * Track coloring on the Viewer (CONTEXT.md, Track coloring; ADR 0001): the structure
 * appearance names a track file, `{ url, name }`, and this reads it and plugs the track
 * material provider in through the signal port, in place of the color ramp. It is drawn
 * again for each ensemble group, whose genomic extents and chromosome differ; the file is
 * fetched once. `null` returns the ensemble to the color ramp.
 *
 * In the full app a person ticks IGV tracks instead (igvTrackMaterialAdapter.js). Both feed
 * the same core, so one track gives the same colors in both.
 */
class TrackColoring {

    constructor({ ensembleManager, sceneManager, trackMaterialProvider, colorRampMaterialProvider, genomicNavigator, readTrack = readTrackFile }) {
        Object.assign(this, { ensembleManager, sceneManager, trackMaterialProvider, colorRampMaterialProvider, genomicNavigator, readTrack })

        // The file last read, as { url, track }, so a group change need not fetch it again.
        this.cachedTrack = undefined

        // What the track provider was last computed for: { url, extents }.
        this.shownFor = undefined

        // A file that could not be read is reported once; the state keeps naming it until cleared.
        this.failedURL = undefined
    }

    /**
     * Show `trackColoring`, `{ url, name }` or null. Resolves to why it cannot be shown, the
     * first time it cannot; otherwise to undefined.
     */
    async draw(trackColoring) {

        if (!trackColoring) {
            this.failedURL = undefined
            this.showColorRamp()
            return undefined
        }

        const { url, name } = trackColoring
        const { ensembleManager, sceneManager, trackMaterialProvider } = this

        if (!ensembleManager.datasource || url === this.failedURL) return undefined

        const extents = ensembleManager.getCurrentGenomicExtentList()
        const isShown = sceneManager.materialProvider === trackMaterialProvider
        if (isShown && url === this.shownFor?.url && extents === this.shownFor.extents) return undefined

        let track
        try {
            track = await this.trackAt(url)
        } catch (error) {
            this.failedURL = url
            this.showColorRamp()
            return `The track ${ name } could not color the ensemble: ${ error.message }`
        }

        trackMaterialProvider.clearAllTracks()
        trackMaterialProvider.setTrack(name, {
            extents,
            featuresPerExtent: featuresPerExtent(track, ensembleManager.locus.chr, extents),
            ...(track.color && { trackColorOf: () => track.color }),
        })
        this.shownFor = { url, extents }

        sceneManager.setMaterialProvider(trackMaterialProvider)
        this.genomicNavigator.repaint()
        return undefined
    }

    async trackAt(url) {
        if (url !== this.cachedTrack?.url) {
            this.cachedTrack = undefined
            this.cachedTrack = { url, track: await this.readTrack(url) }
        }
        return this.cachedTrack.track
    }

    showColorRamp() {
        this.shownFor = undefined
        this.trackMaterialProvider.clearAllTracks()
        if (this.sceneManager.materialProvider === this.trackMaterialProvider) {
            this.sceneManager.setMaterialProvider(this.colorRampMaterialProvider)
            this.genomicNavigator.repaint()
        }
    }
}

export default TrackColoring
