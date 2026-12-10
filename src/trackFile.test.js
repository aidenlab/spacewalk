import { describe, it, expect } from 'vitest'
import { gzipSync } from 'node:zlib'
import { parseTrackText, readTrackFile, featuresPerExtent } from './trackFile.js'

const subcompartments = [
    'track name="A673 subcompartments" itemRgb="On"',
    'chr7\t0\t100\tA1\t0\t.\t0\t100\t245,47,32',
    'chr7\t100\t300\tB1\t0\t.\t100\t300\t0,128,0',
    'chr8\t0\t500\tB2\t0\t.\t0\t500\t0,0,255',
].join('\n')

const bedGraph = [
    'track type=bedGraph name="signal"',
    '7\t0\t50\t1.5',
    '7\t50\t100\t-2',
].join('\n')

function respondWith(body, { status = 200 } = {}) {
    return async url => new Response(body, { status, statusText: 404 === status ? 'Not Found' : 'OK', headers: { 'X-Url': url } })
}

describe('parseTrackText', () => {

    it('reads a BED feature with its score and its itemRgb as its color', () => {
        const { features } = parseTrackText(subcompartments)
        expect(features).toHaveLength(3)
        expect(features[ 0 ]).toEqual({ chr: 'chr7', start: 0, end: 100, name: 'A1', score: 0, color: 'rgb(245,47,32)' })
    })

    it('reads a bedGraph value, known by its track line', () => {
        const { features } = parseTrackText(bedGraph)
        expect(features).toEqual([
            { chr: '7', start: 0, end: 50, value: 1.5 },
            { chr: '7', start: 50, end: 100, value: -2 },
        ])
    })

    it('reads a bedGraph without a track line, known by its file name', () => {
        const { features } = parseTrackText('chr1\t10\t20\t3', { url: 'https://example.org/x.bedgraph.gz?download=1' })
        expect(features).toEqual([ { chr: 'chr1', start: 10, end: 20, value: 3 } ])
    })

    it('skips comments, browser lines and blank lines, and gives no color for an itemRgb of 0', () => {
        const { features } = parseTrackText('#comment\nbrowser position chr1:1-2\n\nchr1\t1\t2\tx\t500\t+\t1\t2\t0\n')
        expect(features).toEqual([ { chr: 'chr1', start: 1, end: 2, name: 'x', score: 500, strand: '+' } ])
    })

    it('takes the track line color as the track color', () => {
        expect(parseTrackText('track color=10,20,30\nchr1\t1\t2').color).toBe('rgb(10,20,30)')
        expect(parseTrackText('chr1\t1\t2').color).toBeUndefined()
    })

    it('refuses text that holds no features', () => {
        expect(() => parseTrackText('<!DOCTYPE html><html></html>')).toThrow(/no BED or bedGraph features/)
    })
})

describe('featuresPerExtent', () => {

    const extents = [ { startBP: 0, endBP: 100 }, { startBP: 100, endBP: 200 }, { startBP: 900, endBP: 1000 } ]

    it('lists for each extent the features overlapping it, matching 7 to chr7', () => {
        const track = parseTrackText(bedGraph)
        const perExtent = featuresPerExtent(track, 'chr7', extents)
        expect(perExtent.map(features => features.map(({ start }) => start))).toEqual([ [ 0, 50 ], [], [] ])
    })

    it('matches chr7 in the file to 7 in the ensemble', () => {
        const track = parseTrackText(subcompartments)
        expect(featuresPerExtent(track, '7', extents).map(features => features.map(({ name }) => name))).toEqual([ [ 'A1' ], [ 'B1' ], [] ])
    })

    it('lists nothing for a chromosome the track does not cover', () => {
        const track = parseTrackText(subcompartments)
        expect(featuresPerExtent(track, 'chr21', extents)).toEqual([ [], [], [] ])
    })
})

describe('readTrackFile', () => {

    it('reads a plain-text BED', async () => {
        const track = await readTrackFile('https://example.org/a.bed', { fetch: respondWith(subcompartments) })
        expect(track.features).toHaveLength(3)
    })

    it('reads a gzipped BED the server sends as bytes', async () => {
        const track = await readTrackFile('https://example.org/a.bed.gz', { fetch: respondWith(gzipSync(subcompartments)) })
        expect(track.features).toHaveLength(3)
    })

    it('fetches the URL the mapper gives', async () => {
        let fetched
        const fetch = async url => { fetched = url; return new Response(bedGraph) }
        await readTrackFile('https://www.encodeproject.org/x.bed', { fetch, mapURL: url => `/__proxy/${ url }` })
        expect(fetched).toBe('/__proxy/https://www.encodeproject.org/x.bed')
    })

    it('rejects with the status when the file cannot be fetched', async () => {
        await expect(readTrackFile('https://example.org/missing.bed', { fetch: respondWith('', { status: 404 }) }))
            .rejects.toThrow(/404/)
    })
})
