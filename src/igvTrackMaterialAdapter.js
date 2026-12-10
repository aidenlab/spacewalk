import { isUsableColor } from './extentShading.js'
import { trackIdFromBrowser } from './trackId.js'

/**
 * The full app's thin igv adapter for the track material provider: it pulls a track's features
 * out of igv for each genomic extent and hands them to the igv-free core
 * (trackMaterialProvider.js), under the track's `name|index` id. MaterialProviderController
 * drives it when a person ticks the checkbox beside an IGV track.
 */
class IGVTrackMaterialAdapter {

    constructor({ trackMaterialProvider, ensembleManager }) {
        this.trackMaterialProvider = trackMaterialProvider
        this.ensembleManager = ensembleManager
    }

    async configure(track) {
        const [ viewport ] = track.trackView.viewports
        const { chr, bpPerPixel } = track.browser.referenceFrameList[ 0 ]
        const extents = this.ensembleManager.getCurrentGenomicExtentList()

        // One entry per genomic extent, empty when nothing lies under it, so colors stay aligned
        // with extents. shadeExtents measures how many bases each feature covers.
        const featuresPerExtent = []
        for (const { startBP, endBP } of extents) {
            const features = await viewport.getFeatures(track, chr, startBP, endBP, bpPerPixel)
            featuresPerExtent.push(features || [])
        }

        this.trackMaterialProvider.setTrack(trackIdFromBrowser(track, track.browser), {
            extents,
            featuresPerExtent,
            trackColorOf: feature => this.trackColorOf(track, feature)
        })
    }

    removeTrackInstance(track) {
        this.trackMaterialProvider.removeTrack(trackIdFromBrowser(track, track.browser))
    }

    removeTrack(trackName) {
        this.trackMaterialProvider.removeTracksNamed(trackName)
    }

    // The track's color for a feature that has none of its own
    trackColorOf(track, feature) {
        const candidates = [
            typeof track.getColorForFeature === 'function' ? track.getColorForFeature(feature) : undefined,
            track.color,
            track.defaultColor
        ]
        return candidates.find(color => typeof color === 'string' && isUsableColor(color)) || this.trackMaterialProvider.colorMaximum
    }
}

export default IGVTrackMaterialAdapter
