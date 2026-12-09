import { hexOrRGB255StringtoRGB255, rgb255Lerp } from './utils/colorUtils.js'

// One bead stands for a long stretch of genome, often many features. Each bead is one
// sample of the track, so every feature is weighted by the bases of the bead it covers.

function basesCovered({ start, end }, { startBP, endBP }) {
    return Math.max(0, Math.min(end, endBP) - Math.max(start, startBP))
}

function dominantColor(features, extent, colorOf) {
    const basesByColor = new Map()
    for (const feature of features) {
        const bases = basesCovered(feature, extent)
        const color = feature.color || colorOf(feature)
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
    return hexOrRGB255StringtoRGB255(best)
}

function dominantFeature(features, extent) {
    return features.reduce((best, feature) => {
        return basesCovered(feature, extent) > basesCovered(best, extent) ? feature : best
    })
}

function weightedValue(features, extent) {
    let sum = 0
    let bases = 0
    for (const feature of features) {
        const b = basesCovered(feature, extent)
        sum += feature.value * b
        bases += b
    }
    return sum / bases
}

// A feature's own color names what it is (a subcompartment, a chromatin state): paint it,
// never shade it. Only scores on features without a color of their own are amounts.
function isShadedByScore(coveringPerBead) {
    const all = coveringPerBead.flat()
    return all.length > 0 && all.every(feature => !feature.color && Number.isFinite(feature.value))
}

function shadeByScore(coveringPerBead, extents, colorMinimum, colorOf) {
    const samples = coveringPerBead.map((features, i) => {
        if (features.length === 0) return undefined
        const extent = extents[ i ]
        return {
            value: weightedValue(features, extent),
            color: hexOrRGB255StringtoRGB255(colorOf(dominantFeature(features, extent)))
        }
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

function shadeBeads({ extents, featuresPerBead, colorMinimum, colorOf }) {
    const coveringPerBead = featuresPerBead.map((features, i) => {
        return features.filter(feature => basesCovered(feature, extents[ i ]) > 0)
    })

    if (isShadedByScore(coveringPerBead)) {
        return shadeByScore(coveringPerBead, extents, colorMinimum, colorOf)
    }

    const colors = coveringPerBead.map((covering, i) => {
        return covering.length === 0 ? colorMinimum : dominantColor(covering, extents[ i ], colorOf)
    })
    return { colors }
}

// Renderers ask for a color by interpolant along the chain; bead i of n sits at (i + 1/2) / n.
// Bead centers land exactly on their own color; points between centers mix the two neighbors.
function sampleColorList(colorList, interpolant, mix = (a, b, t) => a + (b - a) * t) {
    const last = colorList.length - 1
    const x = Math.min(Math.max(interpolant * colorList.length - 0.5, 0), last)
    const i = Math.floor(x)
    const t = x - i
    return t === 0 ? colorList[ i ] : mix(colorList[ i ], colorList[ i + 1 ], t)
}

export { shadeBeads, sampleColorList }
