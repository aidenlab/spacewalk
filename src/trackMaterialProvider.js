import { rgb255ToThreeJSColor, blendColorsLab } from './utils/colorUtils.js'
import { shadeExtents, sampleColorList, isUsableColor } from './extentShading.js'
import { trackIdFromBrowser } from './trackId.js'

class TrackMaterialProvider {

    constructor (colorMinimum, colorMaximum, ensembleManager) {
        this.colorMinimum = colorMinimum;
        this.colorMaximum = colorMaximum;
        this.ensembleManager = ensembleManager;
        this.trackColorLists = new Map();
        this.trackDataRanges = new Map();
    }

    async configure(track) {
        const [viewport] = track.trackView.viewports;
        const { chr, bpPerPixel } = track.browser.referenceFrameList[0];
        const genomicExtentList = this.ensembleManager.getCurrentGenomicExtentList();

        // Collect features for all genomic extents
        const allFeaturesPerExtent = await this.collectFeaturesForExtents(viewport, track, chr, bpPerPixel, genomicExtentList);

        // One color per genomic extent, each feature weighted by the bases of the extent it covers
        const { colors, range } = shadeExtents({
            extents: genomicExtentList,
            featuresPerExtent: allFeaturesPerExtent,
            colorMinimum: this.colorMinimum,
            trackColorOf: feature => this.trackColorOf(track, feature)
        });

        // Store color list in the map using a unique track identifier
        // Use track name + index to ensure uniqueness for tracks with same name
        const trackId = this.getUniqueTrackId(track);
        this.trackColorLists.set(trackId, colors.map(({ r, g, b }) => rgb255ToThreeJSColor(r, g, b)));

        if (range) {
            this.trackDataRanges.set(trackId, range);
        } else {
            this.trackDataRanges.delete(trackId);
        }

        // Update the aggregated color list by blending all track color lists
        this.updateAggregatedColorList();
    }

    removeTrack(trackName) {
        // Find and remove all tracks with this name
        const keysToDelete = [];
        for (const [trackId, colorList] of this.trackColorLists.entries()) {
            if (trackId.startsWith(trackName + '|')) {
                keysToDelete.push(trackId);
            }
        }

        keysToDelete.forEach(key => {
            this.trackColorLists.delete(key);
            this.trackDataRanges.delete(key);
        });

        // Update the aggregated color list after removing tracks
        this.updateAggregatedColorList();
    }

    removeTrackInstance(track) {
        // Remove a specific track instance using its unique ID
        const trackId = this.getUniqueTrackId(track);
        this.trackColorLists.delete(trackId);
        this.trackDataRanges.delete(trackId);

        // Update the aggregated color list after removing the track
        this.updateAggregatedColorList();
    }

    getUniqueTrackId(track) {
        // Canonical id scheme shared with MaterialProviderController (see src/trackId.js)
        return trackIdFromBrowser(track, track.browser);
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

    hasTrack(trackName) {
        // Check if any track with this name exists
        for (const trackId of this.trackColorLists.keys()) {
            if (trackId.startsWith(trackName + '|')) {
                return true;
            }
        }
        return false;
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

    // One entry per genomic extent, empty when nothing lies under it, so colors stay aligned with extents.
    // shadeExtents measures how many bases each feature covers and drops those that only touch.
    async collectFeaturesForExtents(viewport, track, chr, bpPerPixel, genomicExtentList) {
        const result = [];

        for (const { startBP, endBP } of genomicExtentList) {
            const features = await viewport.getFeatures(track, chr, startBP, endBP, bpPerPixel);
            result.push(features || []);
        }

        return result;
    }

    // The track's color for a feature that has none of its own
    trackColorOf(track, feature) {
        const candidates = [
            typeof track.getColorForFeature === 'function' ? track.getColorForFeature(feature) : undefined,
            track.color,
            track.defaultColor
        ];
        return candidates.find(color => typeof color === 'string' && isUsableColor(color)) || this.colorMaximum;
    }

    colorForInterpolant(interpolant) {
        return sampleColorList(this.finalColorList, interpolant, (a, b, t) => a.clone().lerp(b, t))
    }

}

export default TrackMaterialProvider;

