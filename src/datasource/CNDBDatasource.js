import * as THREE from 'three'
import {openH5File} from 'hdf5-indexed-reader'
import {FileUtils} from 'igv-utils'
import { SpacewalkGlobals } from '../spacewalkGlobals.js'
import {withSpinner} from "../utils/utils.js"
import { probe, KIND } from "../net/remoteResource.js"
import {createCleanFlatXYZList} from "../utils/mathUtils.js"
import { updateEnsembleGroupDisplay } from "../guiManager.js"
import { updateEnsembleGroupSelect, updateReplicaPicker, setReplicaPickerCurrentGroup } from "../spacewalkFileLoadWidgetServices.js"
import { resolveGenomeAssembly } from "./genomeAssembly.js"
import {
    chromosomeFromEnsembleGroupKey,
    genomicExtentListFromPositions,
    frameNameForTraceIndex,
    replicaCatalogFromEnsembleGroupKeys,
    defaultEnsembleGroupKey,
    ensembleGroupLabel,
} from "./cndb.js"

// Reads a CNDB file (Nucleome Data Bank, HDF5). Same duck-typed surface as
// SWBDatasource. Each replica<N>_chr<C> chain is an ensemble group; its frames
// spatial_position/1..N are the traces. Single-point only.
// See development-notes/cndb.md.
class CNDBDatasource {

    // Why live maps can't be made for this ensemble; undefined when they can
    // (SWBDatasource leaves it undefined). CNDB live maps are out of scope
    // (#159): see .out-of-scope/cndb-live-contact-maps.md.
    get liveMapsUnavailableReason() {
        return 'Live contact and distance maps are not available for CNDB ensembles: the ensemble is too large to build maps from in the browser.'
    }

    get isPointCloud() {
        return false
    }

    dispose() {
        this.hdf5 = undefined
        this.header = undefined
        this.ensembleGroupKeys = undefined
        this.replicaCatalog = undefined
    }

    // genome: the assembly the caller names, if any (#160). The header names
    // none, so it stands in for the hg38 default; see resolveGenomeAssembly.
    async load(path, ensembleGroupKey, genome) {

        SpacewalkGlobals.url = false === FileUtils.isFilePath(path) ? path : undefined

        // Preflight a remote file, as SWBDatasource does: a definitive failure
        // aborts with a clean RemoteError; a probe that can't connect falls
        // through to the reader.
        if (false === FileUtils.isFilePath(path)) {
            const remoteError = await probe(path, { expect: 'hdf5' })
            if (remoteError && KIND.NETWORK !== remoteError.kind) {
                throw remoteError
            }
        }

        // 64KB pages: ENCODE's CNDB _index is tens of MB; the reader's 2KB
        // default would make that thousands of range requests.
        const source = FileUtils.isFilePath(path) ? { file: path } : { url: path }
        const hdf5 = await openH5File({ ...source, fetchSize: 65536, maxSize: 4_000_000 })

        await withSpinner(async () => {

            this.hdf5 = hdf5
            const headerGroup = await hdf5.get('/Header')
            this.header = await headerGroup.attrs

            const keys = await hdf5.keys
            this.ensembleGroupKeys = keys.filter(key => 'Header' !== key && '_index' !== key)

            // Undefined if a chain is not named replica<N>_chr<C>: then the
            // flat picker and the file's first key, as for .sw.
            this.replicaCatalog = replicaCatalogFromEnsembleGroupKeys(this.ensembleGroupKeys)

            this.currentEnsembleGroupKey = ensembleGroupKey || (this.replicaCatalog ? defaultEnsembleGroupKey(this.replicaCatalog) : this.ensembleGroupKeys[ 0 ])

            await this.updateWithEnsembleGroupKey(this.currentEnsembleGroupKey)
        })

        // Every load refills the picker, one group or many, so the previous
        // file's groups are never left behind.
        if (this.replicaCatalog) {
            updateReplicaPicker(this.replicaCatalog, this.currentEnsembleGroupKey)
        } else {
            updateEnsembleGroupSelect(this.ensembleGroupKeys)
        }

        return { sample: 'Unspecified Sample', genomeAssembly: resolveGenomeAssembly(this.header.genome, 'hg38', genome) }
    }

    async updateWithEnsembleGroupKey(ensembleGroupKey) {

        const dataset = await this.hdf5.get(`${ ensembleGroupKey }/genomic_position`)
        this.genomicExtentList = genomicExtentListFromPositions(await dataset.value)

        const chr = chromosomeFromEnsembleGroupKey(ensembleGroupKey) || this.header.chromosome
        if (undefined === chr) {
            console.warn(`CNDBDatasource - no chromosome in group name ${ ensembleGroupKey } or Header`)
        }

        this.locus =
            {
                chr,
                genomicStart: this.genomicExtentList[ 0 ].startBP,
                genomicEnd: this.genomicExtentList[ this.genomicExtentList.length - 1 ].endBP
            }

        console.log(`CNDBDatasource - chromosome ${ chr }`)

        this.vertexListCount = undefined

        updateEnsembleGroupDisplay(ensembleGroupLabel(ensembleGroupKey))
        setReplicaPickerCurrentGroup(ensembleGroupKey)
    }

    async getVertexListCount() {

        if (undefined === this.vertexListCount) {
            const group = await this.hdf5.get(`${ this.currentEnsembleGroupKey }/spatial_position`)
            const frameNames = await group.keys
            this.vertexListCount = frameNames.length
        }

        return this.vertexListCount
    }

    async createTrace(i) {

        return await withSpinner(async () => {

            const path = `${ this.currentEnsembleGroupKey }/spatial_position/${ frameNameForTraceIndex(i) }`
            const timerLabel = `createTrace() - retrieve dataset: ${ path }`
            console.time(timerLabel)
            const dataset = await this.hdf5.get(path)
            const numbers = await dataset.value
            console.timeEnd(timerLabel)

            this.currentTraceIndex = i
            this.currentGenomicExtentList = this.genomicExtentList

            return createCleanFlatXYZList(numbers).map((xyz, index) => {
                const { interpolant } = this.currentGenomicExtentList[ index ]
                return { interpolant, xyz, drawUsage: THREE.StaticDrawUsage }
            })
        })
    }
}

export default CNDBDatasource
