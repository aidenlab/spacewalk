import * as THREE from "three"
import {FileUtils} from "igv-utils"
import { includes } from "./utils/mathUtils.js"
import {withSpinner} from "./utils/utils.js"
import SWBDatasource from "./datasource/SWBDatasource.js"
import CNDBDatasource from "./datasource/CNDBDatasource.js"

class EnsembleManager {

    async loadURL(url, traceKey, ensembleGroupKey, genome) {

        const extension = FileUtils.getExtension(url)
        if ('sw' === extension) {
            await this.loadDatasource(url, new SWBDatasource(), parseInt(traceKey), ensembleGroupKey)
        } else if ('cndb' === extension) {
            await this.loadDatasource(url, new CNDBDatasource(), parseInt(traceKey), ensembleGroupKey, genome)
        } else if ('swt' === extension) {
            const message = 'Spacewalk no longer reads .swt files. Please convert your file to the .sw HDF5 format using swt2sw (https://github.com/turner/swt2sw) and try again.'
            console.warn(message)
            throw new Error(message)
        } else {
            // Without this, an unrecognized path loads nothing and the caller
            // crashes on the missing datasource. A common way in: pasting a
            // Spacewalk page URL (…/?file=…) into Load URL — the query is
            // stripped before the extension is read.
            throw new Error('Spacewalk opens .sw and .cndb files. Give the URL of the file itself, not of a Spacewalk page.')
        }

    }

    async loadEnsembleGroup(ensembleGroupKey) {

        await withSpinner(async () => {

            let str = `loadEnsembleGroup(${ ensembleGroupKey })`
            console.time(str)

            this.datasource.currentEnsembleGroupKey = ensembleGroupKey
            await this.datasource.updateWithEnsembleGroupKey(ensembleGroupKey)
            this.currentIndex = 0
            this.currentTrace = await this.createTrace(this.currentIndex)

            console.timeEnd(str)
        })
    }

    async loadDatasource(path, datasource, index, ensembleGroupKey, genome) {

        const { sample, genomeAssembly } = await withSpinner(() => datasource.load(path, ensembleGroupKey, genome))

        this.sample = sample
        this.genomeAssembly = genomeAssembly

        if (this.datasource) {
            this.datasource.dispose()
        }
        this.datasource = datasource

        const initialIndex = index || 0
        this.currentTrace = await this.createTrace(initialIndex)
        this.currentIndex = initialIndex

    }

    createEventBusPayload() {

        const { chr, genomicStart, genomicEnd } = this.datasource.locus

        const payload =
            {
                sample: this.sample,
                genomeAssembly: this.genomeAssembly,
                chr,
                genomicStart,
                genomicEnd,
                genomicExtentList : this.getCurrentGenomicExtentList(),
                initialIndex: this.currentIndex,
                trace: this.currentTrace
            };

        return payload
    }

    async createTrace(i) {
        return await this.datasource.createTrace(i)
    }

    async getTraceCount() {
        if (!this.datasource) {
            return 0
        }
        return await this.datasource.getVertexListCount()
    }

    getCurrentGenomicExtentList() {
        return this.datasource.currentGenomicExtentList
    }

    getGenomicInterpolantWindowList(interpolantList) {

        if (undefined === interpolantList) {
            console.error('Error: no interpolant list')
        }

        const interpolantWindowList = [];

        const genomicExtentList = this.getCurrentGenomicExtentList()

        for (const genomicExtent of genomicExtentList) {

            let { start:a, end:b } = genomicExtent

            for (const interpolant of interpolantList) {
                if ( includes({ a, b, value: interpolant }) ) {
                    // Carry the matching continuous interpolant, not just the window index, so a
                    // producer can drive the gliding ribbon bead. See the continuous-locator RFC.
                    interpolantWindowList.push({ genomicExtent, index: genomicExtentList.indexOf(genomicExtent), interpolant })
                }
            }
        }

        return 0 === interpolantWindowList.length ? undefined : interpolantWindowList;
    }

    getLiveMapTraceLength() {
        if (this.datasource instanceof SWBDatasource && true === this.isPointCloud) {
            return this.datasource.globaleGenomicExtentList.length
        } else {
            return this.currentTrace.length
        }
    }

    get isPointCloud(){
        return this.datasource.isPointCloud
    }

    // Undefined when live maps can be made for the loaded ensemble.
    get liveMapsUnavailableReason(){
        return this.datasource.liveMapsUnavailableReason
    }

    get locus(){
        if (this.datasource) {
            return this.datasource.locus
        } else {
            return undefined
        }
    }

    static getTraceBounds(trace){

        const boundingBox = new THREE.Box3()

        const probe = new THREE.Vector3()
        for (let { xyz } of trace) {

            if (Array.isArray(xyz)) {

                for (let i = 0; i < xyz.length; i += 3) {
                    probe.set(xyz[ i ], xyz[ i + 1 ], xyz[ i + 2])
                    boundingBox.expandByPoint(probe)
                }
            } else {
                probe.set(xyz.x, xyz.y, xyz.z)
                boundingBox.expandByPoint(probe)
            }

        }

        const { min, max } = boundingBox;

        const boundingSphere = new THREE.Sphere();
        boundingBox.getBoundingSphere(boundingSphere);
        const { center, radius } = boundingSphere;

        return { min, max, center, radius }
    }

    static getSingleCentroidVertices(trace, doFilterMissingData) {

        let list
        if (true === doFilterMissingData) {
            list = trace.filter(({ xyz }) => undefined === xyz.isMissingData)
        } else {
            list = trace
        }

        return list.map(({ xyz }) => new THREE.Vector3(xyz.x, xyz.y, xyz.z))

    }

}

export default EnsembleManager
