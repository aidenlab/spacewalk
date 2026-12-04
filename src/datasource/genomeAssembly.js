import genomes from '../resources/genomes.json'

// The bundled genome list is the source of truth for .sw assemblies. It is also
// IGVPanel's default genomeList, but is read directly so the .sw datasource can
// resolve an assembly without an IGV panel.
const knownGenomeIDs = new Set(genomes.map(({ id }) => id))

// Precedence: a genome the header names and Spacewalk recognizes, then the
// caller's genome (a launch that names one, #160), then fallback: hg19 for .sw
// (historical), hg38 for CNDB (ENCODE's CNDB files are GRCh38). The warning
// names the last value tried: the caller's genome if given, else the header's.
function resolveGenomeAssembly(headerGenome, fallback = 'hg19', callerGenome) {

    for (const candidate of [ headerGenome, callerGenome ]) {
        const genomeID = woollyMammothGenomeIDHack(grcNameToGenomeID(candidate))
        if (knownGenomeIDs.has(genomeID)) {
            return genomeID
        }
    }

    console.warn(`Warning: Unrecognized genome ${ callerGenome || headerGenome || 'undefined' }. Using ${ fallback }.`)
    return fallback
}

// ENCODE names assemblies by their GRC name; Spacewalk and igv use UCSC IDs.
// Only this pair: ENCODE gives other assemblies (hg19, mm10) as UCSC IDs already.
const grcNames = { grch38: 'hg38', grch37: 'hg19' }

function grcNameToGenomeID(str) {
    return grcNames[ String(str).toLowerCase() ] || str
}

function woollyMammothGenomeIDHack(str) {
    return 'woolly mammoth' === str ? 'Loxafr3.0_HiC' : str
}

export { resolveGenomeAssembly }
