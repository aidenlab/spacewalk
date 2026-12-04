import { describe, it, expect, beforeEach, vi } from 'vitest'

// The seam this covers: whether a loaded contact map is included in the saved
// session and the shared session URL. A *live* contact map is derived from the
// ensemble in the viewer — it has no URL to restore from — so it must never be
// serialized. That guard sat inert for eighteen months (issue #84) because it
// tested a juicebox.js property that no longer exists, and nothing exercised it.

// `compressedSession()` returns the whole parameter, prefix and all — the
// `blob:` is load-bearing here rather than decoration: it is the character
// sequence a percent-encoding regression would mangle into `blob%3A`, and the
// mock carried no colon at all until #86, so the encoding was untestable.
vi.mock('juicebox.js', () => ({
    default: {
        toJSON: () => ({ url: 'map.hic' }),
        compressedSession: () => 'session=blob:JUICEBOXBLOB'
    }
}))

vi.mock('igv-utils', () => ({
    BGZip: { compressString: () => 'SPACEWALKBLOB' }
}))

vi.mock('./panel.js', () => ({
    default: { toJSON: () => ({}), setState: () => {} }
}))

vi.mock('./guiManager.js', () => ({
    default: { updateRenderStyleWidgetState: () => {}, updateStructureAppearanceWidgetState: () => {} }
}))

vi.mock('./share/shareHelper.js', () => ({
    shortenURL: async url => url
}))

vi.mock('./widgets/presentResourceError.js', () => ({
    presentResourceError: () => {},
    presentResourceErrors: () => {}
}))

const { SessionService } = await import('./sessionServices.js')
const { SpacewalkGlobals } = await import('./spacewalkGlobals.js')

// dataset === undefined models "no map loaded"; the two flavors below are the
// only shapes juicebox.js produces once one is.
const hicDataset = { url: 'map.hic', isLive: false }
const liveDataset = { isLive: true }

const createService = dataset => new SessionService({
    ensembleManager: {
        locus: { chr: 'chr1', genomicStart: 0, genomicEnd: 1000 },
        currentIndex: 0,
        datasource: { currentEnsembleGroupKey: 'group' }
    },
    sceneManager: { renderStyle: 'render-style-ball-stick' },
    igvPanel: {
        getSessionState: () => 'none',
        browser: { toJSON: () => ({ tracks: [] }), compressedSession: () => 'IGVBLOB' }
    },
    juiceboxPanel: { browser: { dataset } },
    trackMaterialProvider: {},
    cameraLightingRig: { getState: () => ({}) },
    ensembleIngestionController: {}
})

beforeEach(() => {
    SpacewalkGlobals.url = 'ensemble.sw'
    vi.stubGlobal('window', { location: { href: 'https://spacewalk.app/index.html' } })
})

describe('SessionService.toJSON', () => {

    it('includes the juicebox payload when a Hi-C map is loaded', () => {
        expect(createService(hicDataset).toJSON().juicebox).toEqual({ url: 'map.hic' })
    })

    it('omits the juicebox payload when a live contact map is loaded', () => {
        expect(createService(liveDataset).toJSON()).not.toHaveProperty('juicebox')
    })

    it('omits the juicebox payload when no map is loaded', () => {
        expect(createService(undefined).toJSON()).not.toHaveProperty('juicebox')
    })

})

describe('SessionService.getShareURL', () => {

    it('includes the juicebox session param when a Hi-C map is loaded', async () => {
        const url = await createService(hicDataset).getShareURL()
        expect(url).toContain('session=blob:JUICEBOXBLOB')
    })

    it('omits the juicebox session param when a live contact map is loaded', async () => {
        const url = await createService(liveDataset).getShareURL()
        expect(url).not.toContain('JUICEBOXBLOB')
        expect(url).toContain('spacewalkSessionURL=')
    })

    it('omits the juicebox session param when no map is loaded', async () => {
        const url = await createService(undefined).getShareURL()
        expect(url).not.toContain('JUICEBOXBLOB')
    })

    /**
     * The live defect behind #86. `encodeURIComponent` turned every value into
     * `blob%3A…`, which juicebox's decoder cannot read: it tests
     * `startsWith('blob:')`, sniffs a percent-encoded value as *not* compressed,
     * and tries to fetch `blob%3A…` as a document. The encoding was defensive
     * against characters `BGZip.compressString` cannot emit.
     *
     * Asserted on all three parameters, not just juicebox's. One parameter
     * spelled differently from its two neighbours is the shape of the bug, so
     * the sameness is what the test pins.
     *
     * @see juicebox.js docs/adr/0011-session-string-is-the-cross-host-contract.md
     *   decision 4
     */
    describe('the three session values are written raw', () => {

        it('percent-encodes nothing', async () => {
            const url = await createService(hicDataset).getShareURL()
            expect(url).not.toContain('%3A')
            expect(url).not.toContain('%')
        })

        it('spells all three prefixes the way a decoder sniffs them', async () => {
            const url = await createService(hicDataset).getShareURL()
            expect(url).toContain('spacewalkSessionURL=blob:SPACEWALKBLOB')
            expect(url).toContain('sessionURL=blob:IGVBLOB')
            expect(url).toContain('session=blob:JUICEBOXBLOB')
        })
    })

})

/**
 * Structure appearance (#128) — how the 3D structure is drawn, as distinct from
 * the furniture around it — rides in the `spacewalk` session block, so a shared
 * URL reopens the same view. The `spacewalk-mcp` Worker reads and writes the same
 * block; the shape is documented in development-notes/spacewalk-mcp/session-format.md.
 */
describe('structure appearance in the session', () => {

    // A sceneManager stand-in that holds an appearance and records what it is given.
    const appearanceHolder = appearance => ({
        renderStyle: 'render-style-ball-stick',
        structureAppearance: appearance,
        setStructureAppearance(value) { this.structureAppearance = value }
    })

    const loadingService = sceneManager => new SessionService({
        ensembleManager: {},
        sceneManager,
        igvPanel: {},
        juiceboxPanel: {},
        trackMaterialProvider: {},
        cameraLightingRig: {},
        ensembleIngestionController: { ingestEnsemblePath: async () => {} }
    })

    const changed = {
        ballRadiusIndex: 8,
        stickRadiusIndex: 2,
        sticksVisible: false,
        pointSizeRadiusFraction: 0.125,
        pointOpacity: 0.6,
        colorRamp: 'some_other_ramp',
        isCircular: true
    }

    it('reproduces every field when a written session is read back', async () => {
        const writer = createService(hicDataset)
        writer.sceneManager = appearanceHolder({ ...changed })
        const json = JSON.parse(JSON.stringify(writer.spacewalkToJSON()))

        const reader = appearanceHolder(undefined)
        await loadingService(reader).loadSpacewalkSession(json)

        expect(reader.structureAppearance).toEqual(changed)
    })

    it('loads a session written before structure appearance existed with the defaults', async () => {
        const old = { url: 'ensemble.sw', traceKey: '0', ensembleGroupKey: 'group', renderStyle: 'render-style-ball-stick', panelVisibility: {} }

        const reader = appearanceHolder({ ...changed })
        await loadingService(reader).loadSpacewalkSession(old)

        expect(reader.structureAppearance).toEqual({
            ballRadiusIndex: 5,
            stickRadiusIndex: 5,
            sticksVisible: true,
            pointSizeRadiusFraction: null,
            pointOpacity: 0.375,
            colorRamp: 'peter_kovesi_rainbow_bgyr_35_85_c72_n256',
            isCircular: false
        })
    })

})

/**
 * The genome an ensemble opened with (#164). A CNDB header names no genome, so a
 * launch can name one (#160); the session keeps it, or a restore falls back to
 * hg38 while IGV's own block restores the launch genome. The reader passes it to
 * `ingestEnsemblePath` as the caller's genome; `resolveGenomeAssembly` still lets
 * a recognized header genome win, so a `.sw` keeps its own.
 */
describe('the genome in the session', () => {

    const recordingService = calls => new SessionService({
        ensembleManager: {},
        sceneManager: { renderStyle: 'render-style-ball-stick', setStructureAppearance() {} },
        igvPanel: {},
        juiceboxPanel: {},
        trackMaterialProvider: {},
        cameraLightingRig: {},
        ensembleIngestionController: { ingestEnsemblePath: async (...args) => { calls.push(args) } }
    })

    it('reopens a shared session on the genome the ensemble opened with', async () => {
        // A CNDB: only its datasource takes the caller's genome; a .sw keeps its header's.
        SpacewalkGlobals.url = 'ensemble.cndb'
        const writer = createService(hicDataset)
        writer.ensembleManager.genomeAssembly = 'mm10'
        const json = JSON.parse(JSON.stringify(writer.spacewalkToJSON()))

        const calls = []
        await recordingService(calls).loadSpacewalkSession(json)

        expect(calls).toEqual([[ 'ensemble.cndb', '0', 'group', 'mm10' ]])
    })

    it('passes no caller genome for a session written before #164', async () => {
        const old = { url: 'ensemble.cndb', traceKey: '3', ensembleGroupKey: 'replica1_chr7', renderStyle: 'render-style-ball-stick', panelVisibility: {} }

        const calls = []
        await recordingService(calls).loadSpacewalkSession(old)

        expect(calls).toEqual([[ 'ensemble.cndb', '3', 'replica1_chr7', undefined ]])
    })

})
