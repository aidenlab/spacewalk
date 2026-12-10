/**
 * A small reader for the track files the Viewer colors an ensemble from (track coloring,
 * ADR 0001): plain-text BED and bedGraph, gzipped or not. It imports nothing from igv; the
 * features it yields have the shape igv's do, so the coloring core treats both alike.
 *
 * From a BED line it takes the name, score, strand and itemRgb (as the feature's color); from
 * a bedGraph line, the value. A file is bedGraph if its track line says `type=bedGraph` or its
 * name ends in .bedgraph or .bdg; otherwise it is BED.
 */

// Maps a URL to the one actually fetched. The Viewer page sets the dev-only ENCODE proxy mapper here
// (viewerMain.js; development-notes/encode-waf-dev-proxy.md); otherwise a URL is fetched as is.
let trackURLMapper = url => url

function setTrackURLMapper(mapURL) {
    trackURLMapper = mapURL
}

/**
 * Fetch and parse a track file.
 * @returns {Promise<{ features: object[], color?: string, byChromosome: Map<string, object[]> }>}
 */
async function readTrackFile(url, { fetch = globalThis.fetch, mapURL = trackURLMapper } = {}) {

    const response = await fetch(mapURL(url))
    if (!response.ok) {
        throw new Error(`The track file could not be fetched (${ response.status } ${ response.statusText })`.trim())
    }

    const bytes = new Uint8Array(await response.arrayBuffer())

    // A server that names the encoding has it undone by the browser; one that sends a .gz as
    // bytes leaves it to us.
    const text = isGzip(bytes) ? await gunzip(bytes) : new TextDecoder().decode(bytes)

    return parseTrackText(text, { url })
}

function isGzip(bytes) {
    return bytes.length > 1 && 0x1f === bytes[ 0 ] && 0x8b === bytes[ 1 ]
}

async function gunzip(bytes) {
    const stream = new Blob([ bytes ]).stream().pipeThrough(new DecompressionStream('gzip'))
    return new Response(stream).text()
}

function parseTrackText(text, { url } = {}) {

    const lines = text.split(/\r?\n/)
    const trackLine = lines.find(line => line.startsWith('track'))
    const isBedGraph = /type\s*=\s*"?bedGraph/i.test(trackLine ?? '') || /\.(bedgraph|bdg)(\.gz)?$/i.test(pathOf(url))

    const features = []
    for (const line of lines) {
        if (isHeader(line)) continue
        const feature = isBedGraph ? bedGraphFeature(line.split('\t')) : bedFeature(line.split('\t'))
        if (feature) features.push(feature)
    }

    if (0 === features.length) {
        throw new Error('The track file holds no BED or bedGraph features')
    }

    const color = rgbOf(attribute(trackLine, 'color'))
    return { features, ...(color && { color }), byChromosome: indexByChromosome(features) }
}

function isHeader(line) {
    return '' === line.trim() || line.startsWith('#') || line.startsWith('track') || line.startsWith('browser')
}

function location(fields) {
    const [ chr, start, end ] = fields
    const location = { chr, start: Number.parseInt(start, 10), end: Number.parseInt(end, 10) }
    return chr && Number.isFinite(location.start) && Number.isFinite(location.end) ? location : undefined
}

function bedGraphFeature(fields) {
    const feature = location(fields)
    const value = Number.parseFloat(fields[ 3 ])
    return feature && Number.isFinite(value) ? { ...feature, value } : undefined
}

function bedFeature(fields) {
    const feature = location(fields)
    if (!feature) return undefined

    const [ , , , name, score, strand, , , itemRgb ] = fields
    if (name) feature.name = name
    if (Number.isFinite(Number.parseFloat(score))) feature.score = Number.parseFloat(score)
    if ('+' === strand || '-' === strand) feature.strand = strand
    const color = rgbOf(itemRgb)
    if (color) feature.color = color
    return feature
}

// "r,g,b" as a CSS color; "0", "." or nothing is no color.
function rgbOf(value) {
    const parts = value?.split(',').map(part => Number.parseInt(part, 10))
    return 3 === parts?.length && parts.every(part => part >= 0 && part <= 255) ? `rgb(${ parts.join(',') })` : undefined
}

function attribute(trackLine, key) {
    const match = trackLine?.match(new RegExp(`\\b${ key }\\s*=\\s*("([^"]*)"|\\S+)`))
    return match ? (match[ 2 ] ?? match[ 1 ]) : undefined
}

function pathOf(url) {
    if ('string' !== typeof url) return ''
    return url.split(/[?#]/)[ 0 ]
}

// `7` and `chr7` name one chromosome.
function chromosomeKey(chr) {
    return chr.replace(/^chr/i, '').toLowerCase()
}

// Per chromosome, sorted by start, with the longest feature's length to bound the search.
function indexByChromosome(features) {
    const index = new Map()
    for (const feature of features) {
        const key = chromosomeKey(feature.chr)
        if (!index.has(key)) index.set(key, { features: [], longest: 0 })
        const entry = index.get(key)
        entry.features.push(feature)
        entry.longest = Math.max(entry.longest, feature.end - feature.start)
    }
    for (const { features } of index.values()) features.sort((a, b) => a.start - b.start)
    return index
}

/**
 * For each genomic extent, the track's features overlapping it on chromosome `chr`: one entry
 * per extent, empty where none lie, so it lines up with the extents as shadeExtents wants.
 */
function featuresPerExtent(track, chr, extents) {

    const entry = track.byChromosome.get(chromosomeKey(chr))
    if (!entry) return extents.map(() => [])

    const { features, longest } = entry
    return extents.map(({ startBP, endBP }) => {
        const overlapping = []
        for (let i = firstStartingAtOrAfter(features, startBP - longest); i < features.length && features[ i ].start < endBP; i++) {
            if (features[ i ].end > startBP) overlapping.push(features[ i ])
        }
        return overlapping
    })
}

function firstStartingAtOrAfter(features, position) {
    let low = 0
    let high = features.length
    while (low < high) {
        const middle = (low + high) >>> 1
        if (features[ middle ].start < position) low = middle + 1
        else high = middle
    }
    return low
}

export { readTrackFile, parseTrackText, featuresPerExtent, setTrackURLMapper }
