// Which ensemble catalog entry holds the companions of a loaded CNDB, and what of
// them is still missing from Juicebox and IGV. Pure: no fetch, no DOM.
// See development-notes/cndb-companion-offer.md.

const ACCESSION = /ENCFF[0-9A-Z]+/

// The ENCFF… accession in a URL or a File's name, or undefined.
function accessionOf(fileOrPath) {
    const text = 'string' === typeof fileOrPath ? fileOrPath : fileOrPath?.name
    return 'string' === typeof text ? text.match(ACCESSION)?.[0] : undefined
}

// The catalog entry that carries companions for this URL or File, or undefined.
// Matched by accession, so a pasted encodeproject URL or a dropped ENCFF….cndb
// finds the same entry as a load from the list.
function findCompanionEntry(sections, fileOrPath) {
    const accession = accessionOf(fileOrPath)
    if (undefined === accession) {
        return undefined
    }
    for (const { files = [] } of sections ?? []) {
        const entry = files.find(file => file.companions && accessionOf(file.url) === accession)
        if (entry) {
            return entry
        }
    }
    return undefined
}

// What to load, given what Juicebox and IGV show now. The offer is made unless
// Juicebox shows the simulated map and IGV shows the BED. Juicebox keeps its
// tracks when a map loads, so its BED is added only when it is not there yet.
function companionLoadPlan({ companions }, { hicURL, igvTrackURLs = [], juiceboxTrackURLs = [] }) {
    const hic = hicURL !== companions.hic
    const igvBed = !igvTrackURLs.includes(companions.bed)
    const juiceboxBed = !juiceboxTrackURLs.includes(companions.bed)
    return { hic, juiceboxBed, igvBed, offer: hic || igvBed }
}

export { findCompanionEntry, companionLoadPlan }
