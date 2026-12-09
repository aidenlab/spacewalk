import { describe, it, expect } from 'vitest'
import { shadeExtents, sampleColorList } from './extentShading.js'

// Invisible bookkeeping only: which color each genomic extent gets from the features under it.
// The rendered result is checked by eye. Expected colors are literals from the spec
// (#177 and development-notes/subcompartment-bed-on-the-ensemble.html), never recomputed.

const WHITE = { r: 255, g: 255, b: 255 }
const RED = 'rgb(245,47,47)'
const BLUE = 'rgb(47,47,139)'

describe('shadeExtents: features with their own color', () => {

    it('colors an extent by the feature covering most of its bases', () => {
        // CNDB extents run 1–50,001; subcompartment features run 0–50,000.
        // The extent covers 49,999 bases of B3 (blue) and 1 base of A1 (red).
        const extents = [ { startBP: 1, endBP: 50001 } ]
        const featuresPerExtent = [ [
            { start: 0, end: 50000, value: 0, color: BLUE },
            { start: 50000, end: 100000, value: 5, color: RED }
        ] ]

        const { colors } = shadeExtents({ extents, featuresPerExtent, colorMinimum: WHITE })

        expect(colors).toEqual([ { r: 47, g: 47, b: 139 } ])
    })

    it('gives an extent with no features the base color and keeps one color per extent', () => {
        const extents = [ { startBP: 0, endBP: 100 }, { startBP: 100, endBP: 200 }, { startBP: 200, endBP: 300 } ]
        const featuresPerExtent = [
            [ { start: 0, end: 100, color: RED } ],
            [],
            [ { start: 200, end: 300, color: BLUE } ]
        ]

        const { colors } = shadeExtents({ extents, featuresPerExtent, colorMinimum: WHITE })

        expect(colors).toEqual([ { r: 245, g: 47, b: 47 }, WHITE, { r: 47, g: 47, b: 139 } ])
    })

    it('ignores features that only touch the extent, and keeps one that matches it exactly', () => {
        const extents = [ { startBP: 100, endBP: 200 }, { startBP: 200, endBP: 300 } ]
        const featuresPerExtent = [
            [ { start: 0, end: 100, color: RED }, { start: 100, end: 200, color: BLUE } ],
            [ { start: 300, end: 400, color: RED } ]
        ]

        const { colors } = shadeExtents({ extents, featuresPerExtent, colorMinimum: WHITE })

        expect(colors).toEqual([ { r: 47, g: 47, b: 139 }, WHITE ])
    })

    it('paints every extent when any feature has its own color, even if the first extent is scored', () => {
        const extents = [ { startBP: 0, endBP: 100 }, { startBP: 100, endBP: 200 } ]
        const featuresPerExtent = [
            [ { start: 0, end: 100, value: 7 } ],
            [ { start: 100, end: 200, value: 1, color: RED } ]
        ]

        const { colors, range } = shadeExtents({ extents, featuresPerExtent, colorMinimum: WHITE, trackColorOf: () => 'rgb(0,0,255)' })

        expect(colors).toEqual([ { r: 0, g: 0, b: 255 }, { r: 245, g: 47, b: 47 } ])
        expect(range).toBeUndefined()
    })
})

describe('shadeExtents: features without a color or score', () => {

    it('colors covered extents in the track color, written as hex or as a name', () => {
        const extents = [ { startBP: 0, endBP: 100 }, { startBP: 100, endBP: 200 } ]
        const featuresPerExtent = [ [ { start: 20, end: 50 } ], [] ]

        const hex = shadeExtents({ extents, featuresPerExtent, colorMinimum: WHITE, trackColorOf: () => '#0000ff' })
        const named = shadeExtents({ extents, featuresPerExtent, colorMinimum: WHITE, trackColorOf: () => 'red' })

        expect(hex.colors).toEqual([ { r: 0, g: 0, b: 255 }, WHITE ])
        expect(named.colors).toEqual([ { r: 255, g: 0, b: 0 }, WHITE ])
    })
})

describe('shadeExtents: features with a score and no color of their own', () => {

    const extents = [ { startBP: 0, endBP: 100 }, { startBP: 100, endBP: 200 }, { startBP: 200, endBP: 300 } ]
    const trackColorOf = () => 'rgb(0,0,255)'

    it('shades each extent by its score averaged over the bases each feature covers', () => {
        const featuresPerExtent = [
            [ { start: 0, end: 100, value: 0 } ],
            [ { start: 100, end: 200, value: 10 } ],
            // 25 bases at 2 and 75 bases at 6: weighted 5, not the plain average 4 or the max 6
            [ { start: 200, end: 225, value: 2 }, { start: 225, end: 300, value: 6 } ]
        ]

        const { colors, range } = shadeExtents({ extents, featuresPerExtent, colorMinimum: WHITE, trackColorOf })

        // halfway from white to blue in linear light is sRGB 188
        expect(colors).toEqual([ WHITE, { r: 0, g: 0, b: 255 }, { r: 188, g: 188, b: 255 } ])
        expect(range).toEqual({ min: 0, max: 10 })
    })

    it('gives the full color when every extent has the same score', () => {
        const featuresPerExtent = [
            [ { start: 0, end: 100, value: 3 } ],
            [ { start: 100, end: 200, value: 3 } ],
            []
        ]

        const { colors } = shadeExtents({ extents, featuresPerExtent, colorMinimum: WHITE, trackColorOf })

        expect(colors).toEqual([ { r: 0, g: 0, b: 255 }, { r: 0, g: 0, b: 255 }, WHITE ])
    })
})

describe('sampleColorList', () => {

    // Numbers stand in for colors, mixed linearly.
    const list = [ 10, 20, 30 ]
    const mix = (a, b, t) => a + (b - a) * t

    it('returns each extent its own color at its center', () => {
        // Extent i of n is centered at (i + 1/2) / n
        expect([ 1 / 6, 3 / 6, 5 / 6 ].map(x => sampleColorList(list, x, mix))).toEqual([ 10, 20, 30 ])
    })

    it('mixes neighbors between extent centers and holds the end colors past the first and last', () => {
        expect(sampleColorList(list, 2 / 6, mix)).toBeCloseTo(15)
        expect(sampleColorList(list, 0, mix)).toBe(10)
        expect(sampleColorList(list, 1, mix)).toBe(30)
    })
})
