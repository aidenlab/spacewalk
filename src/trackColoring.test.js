import { describe, it, expect } from 'vitest'
import TrackColoring from './trackColoring.js'
import TrackMaterialProvider from './trackMaterialProvider.js'
import { parseTrackText } from './trackFile.js'

// The bookkeeping a viewport cannot show you: which provider is plugged in, when the track is
// fetched again, when a failure is reported. The colors themselves are the core's.

const bed = [
    'chr7\t0\t100\tA1\t0\t.\t0\t100\t255,0,0',
    'chr8\t0\t100\tB1\t0\t.\t0\t100\t0,0,255',
].join('\n')

const subcompartments = { url: 'https://example.org/sub.bed.gz', name: 'Subcompartments' }

function makeHarness({ files = { [ subcompartments.url ]: bed } } = {}) {

    const colorRamp = { name: 'color ramp' }
    const trackMaterialProvider = new TrackMaterialProvider({ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 255 })

    const ensembleManager = {
        datasource: {},
        locus: { chr: 'chr7' },
        extents: [ { startBP: 0, endBP: 100 }, { startBP: 100, endBP: 200 } ],
        getCurrentGenomicExtentList() { return this.extents },
    }

    const sceneManager = {
        materialProvider: colorRamp,
        setMaterialProvider(provider) { this.materialProvider = provider },
    }

    let repaints = 0
    const reads = []
    const readTrack = async url => {
        reads.push(url)
        if (!(url in files)) throw new Error('The track file could not be fetched (404 Not Found)')
        return parseTrackText(files[ url ], { url })
    }

    const trackColoring = new TrackColoring({
        ensembleManager,
        sceneManager,
        trackMaterialProvider,
        colorRampMaterialProvider: colorRamp,
        genomicNavigator: { repaint: () => { repaints++ } },
        readTrack,
    })

    return {
        trackColoring, ensembleManager, sceneManager, trackMaterialProvider, colorRamp, reads,
        get repaints() { return repaints },
        // A group change: ingestion plugs the color ramp back in and the extents are new.
        openGroup(chr) {
            ensembleManager.locus = { chr }
            ensembleManager.extents = [ { startBP: 0, endBP: 100 }, { startBP: 100, endBP: 200 } ]
            sceneManager.setMaterialProvider(colorRamp)
        },
        shownAt: i => `#${ trackMaterialProvider.colorForInterpolant((i + 0.5) / 2).getHexString('srgb') }`,
    }
}

describe('TrackColoring on the Viewer', () => {

    it('colors the ensemble from the track and plugs the track provider in', async () => {
        const h = makeHarness()

        expect(await h.trackColoring.draw(subcompartments)).toBeUndefined()

        expect(h.sceneManager.materialProvider).toBe(h.trackMaterialProvider)
        expect(h.shownAt(0)).toBe('#ff0000')
        expect(h.shownAt(1)).toBe('#ffffff')
        expect(h.repaints).toBe(1)
    })

    it('does nothing again for the state it already shows, and fetches the file once', async () => {
        const h = makeHarness()
        await h.trackColoring.draw(subcompartments)
        await h.trackColoring.draw({ ...subcompartments })

        expect(h.reads).toHaveLength(1)
        expect(h.repaints).toBe(1)
    })

    it('recomputes for the next ensemble group without fetching again', async () => {
        const h = makeHarness()
        await h.trackColoring.draw(subcompartments)

        h.openGroup('chr8')
        await h.trackColoring.draw(subcompartments)

        expect(h.sceneManager.materialProvider).toBe(h.trackMaterialProvider)
        expect(h.shownAt(0)).toBe('#0000ff')
        expect(h.reads).toHaveLength(1)
    })

    it('shows a chromosome the track does not cover as no data', async () => {
        const h = makeHarness()
        h.openGroup('chr21')
        await h.trackColoring.draw(subcompartments)

        expect(h.shownAt(0)).toBe('#ffffff')
        expect(h.shownAt(1)).toBe('#ffffff')
    })

    it('returns to the color ramp when cleared', async () => {
        const h = makeHarness()
        await h.trackColoring.draw(subcompartments)

        await h.trackColoring.draw(null)

        expect(h.sceneManager.materialProvider).toBe(h.colorRamp)
        expect(h.trackMaterialProvider.getTrackNames()).toEqual([])
    })

    it('leaves the color ramp alone when there is nothing to clear', async () => {
        const h = makeHarness()
        await h.trackColoring.draw(null)
        expect(h.repaints).toBe(0)
    })

    it('waits for an ensemble before coloring', async () => {
        const h = makeHarness()
        h.ensembleManager.datasource = undefined

        expect(await h.trackColoring.draw(subcompartments)).toBeUndefined()
        expect(h.reads).toHaveLength(0)
        expect(h.sceneManager.materialProvider).toBe(h.colorRamp)
    })

    it('reports a file it cannot read once, with the reason, and stays on the color ramp', async () => {
        const h = makeHarness()
        const missing = { url: 'https://example.org/missing.bed', name: 'Missing' }

        const failure = await h.trackColoring.draw(missing)
        expect(failure).toMatch(/Missing/)
        expect(failure).toMatch(/404/)
        expect(h.sceneManager.materialProvider).toBe(h.colorRamp)

        expect(await h.trackColoring.draw(missing)).toBeUndefined()
        expect(h.reads).toHaveLength(1)
    })

    it('tries a failed file again once track coloring has been cleared and set again', async () => {
        const h = makeHarness()
        const missing = { url: 'https://example.org/missing.bed', name: 'Missing' }
        await h.trackColoring.draw(missing)

        await h.trackColoring.draw(null)

        expect(await h.trackColoring.draw(missing)).toMatch(/404/)
        expect(h.reads).toHaveLength(2)
    })

    it('replaces one track with the next', async () => {
        const second = { url: 'https://example.org/second.bed', name: 'Second' }
        const h = makeHarness({ files: { [ subcompartments.url ]: bed, [ second.url ]: 'chr7\t0\t200\tX\t0\t.\t0\t200\t0,255,0' } })
        await h.trackColoring.draw(subcompartments)

        await h.trackColoring.draw(second)

        expect(h.shownAt(0)).toBe('#00ff00')
        expect(h.trackMaterialProvider.getTrackNames()).toEqual([ 'Second' ])
    })
})
