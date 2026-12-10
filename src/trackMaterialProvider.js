import { rgb255ToThreeJSColor, blendColorsLab } from './utils/colorUtils.js'
import { shadeExtents, sampleColorList } from './extentShading.js'

/**
 * The track material provider's igv-free core: given a track's features over each genomic
 * extent, it yields one color per extent through shadeExtents, and blends several tracks into
 * the colors renderers sample. It knows no track kind and no viewer: the full app feeds it from
 * igv (igvTrackMaterialAdapter.js), the Viewer from a track file it reads itself
 * (trackColoring.js), so the same track gives the same colors in both.
 *
 * A track is kept under an id its feeder chooses. The full app's ids are `name|index`
 * (trackId.js), which removeTracksNamed() relies on.
 */
class TrackMaterialProvider {

    constructor (colorMinimum, colorMaximum) {
        this.colorMinimum = colorMinimum;
        this.colorMaximum = colorMaximum;
        this.trackColorLists = new Map();
        this.trackDataRanges = new Map();
        this.finalColorList = [];
    }

    /**
     * Color one track, replacing any kept under the same id.
     * @param {string} trackId
     * @param {object} track
     * @param {{ startBP: number, endBP: number }[]} track.extents - the genomic extents, in order
     * @param {object[][]} track.featuresPerExtent - for each extent, the features over it
     * @param {function} [track.trackColorOf] - the track's color for a feature with none of its own
     */
    setTrack(trackId, { extents, featuresPerExtent, trackColorOf = () => this.colorMaximum }) {

        // One color per genomic extent, each feature weighted by the bases of the extent it covers
        const { colors, range } = shadeExtents({
            extents,
            featuresPerExtent,
            colorMinimum: this.colorMinimum,
            trackColorOf
        });

        this.trackColorLists.set(trackId, colors.map(({ r, g, b }) => rgb255ToThreeJSColor(r, g, b)));

        if (range) {
            this.trackDataRanges.set(trackId, range);
        } else {
            this.trackDataRanges.delete(trackId);
        }

        this.updateAggregatedColorList();
    }

    removeTrack(trackId) {
        this.trackColorLists.delete(trackId);
        this.trackDataRanges.delete(trackId);
        this.updateAggregatedColorList();
    }

    // Every track whose id is `name|…`
    removeTracksNamed(trackName) {
        for (const trackId of [ ...this.trackColorLists.keys() ]) {
            if (trackId.startsWith(trackName + '|')) {
                this.trackColorLists.delete(trackId);
                this.trackDataRanges.delete(trackId);
            }
        }
        this.updateAggregatedColorList();
    }

    updateAggregatedColorList() {
        if (this.trackColorLists.size === 0) {
            this.finalColorList = [];
            return;
        }

        if (this.trackColorLists.size === 1) {
            // Only one track - use it directly (no blending needed)
            this.finalColorList = this.trackColorLists.values().next().value;
            return;
        }

        // Multiple tracks - blend them together using LAB color space
        const firstColorList = this.trackColorLists.values().next().value;
        const colorListLength = firstColorList.length;

        if (colorListLength === 0) {
            console.warn('TrackMaterialProvider: Color lists are empty');
            this.finalColorList = [];
            return;
        }

        this.finalColorList = [];

        // Calculate weights for each track based on their data range
        const trackWeights = this.calculateTrackWeights();

        // For each position in the color lists, blend colors from all tracks
        for (let i = 0; i < colorListLength; i++) {
            const rgb255List = [];
            const weights = [];

            // Collect color and weight from each track at this position
            for (const [trackId, colorList] of this.trackColorLists.entries()) {

                const { r, g, b } = colorList[i];
                rgb255List.push([ Math.round(r * 255),Math.round(g * 255),Math.round(b * 255) ]);

                const weight = trackWeights.get(trackId) || 1.0;
                weights.push(weight);
            }

            // Blend colors in LAB space with weights and convert back to Three.js color
            const [r, g, b] = blendColorsLab(rgb255List, weights);
            this.finalColorList.push(rgb255ToThreeJSColor(r, g, b));
        }

        console.log(`TrackMaterialProvider: Blended ${this.trackColorLists.size} tracks into ${this.finalColorList.length} colors`);
    }

    getTrackNames() {
        // Extract unique track names from the keys (remove the index part)
        const trackNames = new Set();
        for (const trackId of this.trackColorLists.keys()) {
            const trackName = trackId.split('|')[0];
            trackNames.add(trackName);
        }
        return Array.from(trackNames);
    }

    clearAllTracks() {
        // Clear all tracks and reset to empty state
        this.trackColorLists.clear();
        this.trackDataRanges.clear();
        this.finalColorList = [];
        console.log('TrackMaterialProvider: Cleared all tracks');
    }

    calculateTrackWeights() {
        const weights = new Map();

        if (this.trackDataRanges.size === 0) {
            // No data ranges available, use equal weights
            for (const trackId of this.trackColorLists.keys()) {
                weights.set(trackId, 1.0);
            }
            return weights;
        }

        // Calculate the total range across all tracks
        const allRanges = Array.from(this.trackDataRanges.values());
        const globalMin = Math.min(...allRanges.map(r => r.min));
        const globalMax = Math.max(...allRanges.map(r => r.max));
        const globalRange = globalMax - globalMin;

        if (globalRange === 0) {
            // All tracks have the same range, use equal weights
            for (const trackId of this.trackColorLists.keys()) {
                weights.set(trackId, 1.0);
            }
            return weights;
        }

        // Calculate weights based on relative data range
        // Tracks with larger ranges get higher weights
        for (const [trackId, range] of this.trackDataRanges.entries()) {
            const trackRange = range.max - range.min;
            const relativeRange = trackRange / globalRange;
            weights.set(trackId, relativeRange);
        }

        console.log('TrackMaterialProvider: Calculated weights:', Object.fromEntries(weights));
        return weights;
    }

    colorForInterpolant(interpolant) {
        return sampleColorList(this.finalColorList, interpolant, (a, b, t) => a.clone().lerp(b, t))
    }

}

export default TrackMaterialProvider;

