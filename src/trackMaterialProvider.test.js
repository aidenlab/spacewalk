import { describe, it, expect } from 'vitest'
import TrackMaterialProvider from './trackMaterialProvider.js'

const snow = { r: 255, g: 255, b: 255 }
const blueberry = { r: 0, g: 0, b: 255 }

const extents = [ { startBP: 0, endBP: 100 }, { startBP: 100, endBP: 200 } ]

// The color shown at the center of extent i of n, as 0–255 sRGB.
function shownAt(provider, i, n = extents.length) {
    return `#${ provider.colorForInterpolant((i + 0.5) / n).getHexString('srgb') }`
}

describe('TrackMaterialProvider, the igv-free coloring core', () => {

    it('colors each extent by the feature covering it, and an uncovered extent as no data', () => {
        const provider = new TrackMaterialProvider(snow, blueberry)
        provider.setTrack('subcompartments', {
            extents,
            featuresPerExtent: [ [ { start: 0, end: 100, color: 'rgb(255,0,0)' } ], [] ],
        })
        expect(shownAt(provider, 0)).toBe('#ff0000')
        expect(shownAt(provider, 1)).toBe('#ffffff')
    })

    it('shades values without a color of their own from no data toward the track color', () => {
        const provider = new TrackMaterialProvider(snow, blueberry)
        provider.setTrack('signal', {
            extents,
            featuresPerExtent: [ [ { start: 0, end: 100, value: 0 } ], [ { start: 100, end: 200, value: 10 } ] ],
        })
        expect(shownAt(provider, 0)).toBe('#ffffff')
        expect(shownAt(provider, 1)).toBe('#0000ff')
    })

    it('takes the color a track gives a feature that has none of its own', () => {
        const provider = new TrackMaterialProvider(snow, blueberry)
        provider.setTrack('peaks', {
            extents,
            featuresPerExtent: [ [ { start: 0, end: 100 } ], [] ],
            trackColorOf: () => 'rgb(0,128,0)',
        })
        expect(shownAt(provider, 0)).toBe('#008000')
    })

    it('replaces a track set again under the same id, and returns to empty when cleared', () => {
        const provider = new TrackMaterialProvider(snow, blueberry)
        const painted = color => ({ extents, featuresPerExtent: [ [ { start: 0, end: 100, color } ], [] ] })

        provider.setTrack('t', painted('rgb(255,0,0)'))
        provider.setTrack('t', painted('rgb(0,255,0)'))
        expect(shownAt(provider, 0)).toBe('#00ff00')
        expect(provider.getTrackNames()).toEqual([ 't' ])

        provider.clearAllTracks()
        expect(provider.getTrackNames()).toEqual([])
    })

    it('removes every track of a name', () => {
        const provider = new TrackMaterialProvider(snow, blueberry)
        const painted = { extents, featuresPerExtent: [ [ { start: 0, end: 100, color: 'red' } ], [] ] }
        provider.setTrack('bed|1', painted)
        provider.setTrack('bed|2', painted)
        provider.setTrack('other|3', painted)

        provider.removeTracksNamed('bed')

        expect(provider.getTrackNames()).toEqual([ 'other' ])
    })
})
