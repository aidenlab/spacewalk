import chroma from 'chroma-js'
import { rgb255Lerp } from './utils/colorUtils.js'

// One genomic extent stands for a long stretch of genome, often many features: each extent
// is one sample of the track, so every feature is weighted by the bases of the extent it covers.

function basesCovered({ start, end }, { startBP, endBP }) {
    return Math.max(0, Math.min(end, endBP) - Math.max(start, startBP))
}

// Any CSS color (hex, rgb(), a name) or an { r, g, b } object, as { r, g, b } 0–255
function toRGB255(color) {
    if (typeof color !== 'string') return color
    const [ r, g, b ] = chroma(color).rgb()
    return { r, g, b }
}

function isUsableColor(color) {
    return typeof color === 'string' ? chroma.valid(color) : color !== undefined && color !== null
}

// The color covering the most bases of the extent
function dominantColor(covering, colorOf) {
    const basesByColor = new Map()
    for (const { feature, bases } of covering) {
        const color = colorOf(feature)
        basesByColor.set(color, (basesByColor.get(color) || 0) + bases)
    }

    let best
    let bestBases = 0
    for (const [ color, bases ] of basesByColor) {
        if (bases > bestBases) {
            best = color
            bestBases = bases
        }
    }
    return toRGB255(best)
}

function weightedValue(covering) {
    let sum = 0
    let totalBases = 0
    for (const { feature, bases } of covering) {
        sum += feature.value * bases
        totalBases += bases
    }
    return sum / totalBases
}

// A feature's own color names what it is (a subcompartment, a chromatin state): paint it,
// never shade it. Only scores on features without a color of their own are amounts.
function isShadedByScore(coveringPerExtent) {
    const all = coveringPerExtent.flat()
    return all.length > 0 && all.every(({ feature }) => !isUsableColor(feature.color) && Number.isFinite(feature.value))
}

function shadeByScore(coveringPerExtent, colorMinimum, trackColorOf) {
    const samples = coveringPerExtent.map(covering => {
        if (covering.length === 0) return undefined
        return { value: weightedValue(covering), color: dominantColor(covering, trackColorOf) }
    })

    const values = samples.filter(Boolean).map(({ value }) => value)
    const min = Math.min(...values)
    const max = Math.max(...values)

    const colors = samples.map(sample => {
        if (sample === undefined) return colorMinimum
        const t = max === min ? 1 : (sample.value - min) / (max - min)
        return rgb255Lerp(colorMinimum, sample.color, t)
    })

    return { colors, range: { min, max } }
}

// trackColorOf(feature): the track's color for a feature that has none of its own
function shadeExtents({ extents, featuresPerExtent, colorMinimum, trackColorOf }) {
    const coveringPerExtent = featuresPerExtent.map((features, i) => {
        return features
            .map(feature => ({ feature, bases: basesCovered(feature, extents[ i ]) }))
            .filter(({ bases }) => bases > 0)
    })

    if (isShadedByScore(coveringPerExtent)) {
        return shadeByScore(coveringPerExtent, colorMinimum, trackColorOf)
    }

    const ownOrTrackColor = feature => isUsableColor(feature.color) ? feature.color : trackColorOf(feature)
    const colors = coveringPerExtent.map(covering => {
        return covering.length === 0 ? colorMinimum : dominantColor(covering, ownOrTrackColor)
    })
    return { colors }
}

// Renderers ask for a color by interpolant along the chain; extent i of n sits at (i + 1/2) / n.
// Extent centers land exactly on their own color; points between centers mix the two neighbors.
function sampleColorList(colorList, interpolant, mix) {
    const last = colorList.length - 1
    const x = Math.min(Math.max(interpolant * colorList.length - 0.5, 0), last)
    const i = Math.floor(x)
    const t = x - i
    return t === 0 ? colorList[ i ] : mix(colorList[ i ], colorList[ i + 1 ], t)
}

export { shadeExtents, sampleColorList, isUsableColor }
