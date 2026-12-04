import { describe, it, expect, vi, afterEach } from 'vitest'
import { resolveGenomeAssembly } from './genomeAssembly.js'

// Invisible bookkeeping: which assembly a .sw header's genome string resolves to.
// Runs against the bundled genome list — no IGV browser, no DOM.
describe('resolveGenomeAssembly', () => {

    afterEach(() => vi.restoreAllMocks())

    it('resolves a known genome to itself', () => {
        expect(resolveGenomeAssembly('hg38')).toBe('hg38')
        expect(resolveGenomeAssembly('mm10')).toBe('mm10')
    })

    it('maps the woolly mammoth header to Loxafr3.0_HiC', () => {
        expect(resolveGenomeAssembly('woolly mammoth')).toBe('Loxafr3.0_HiC')
    })

    it('warns and falls back to hg19 for an unknown genome', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        expect(resolveGenomeAssembly('notAGenome')).toBe('hg19')
        expect(warn).toHaveBeenCalledWith('Warning: Unrecognized genome notAGenome. Using hg19.')
    })

    it('warns and falls back to hg19 for a missing genome', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        expect(resolveGenomeAssembly(undefined)).toBe('hg19')
        expect(warn).toHaveBeenCalledWith('Warning: Unrecognized genome undefined. Using hg19.')
    })

    it('falls back to the assembly the caller names (CNDB: hg38)', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        expect(resolveGenomeAssembly(undefined, 'hg38')).toBe('hg38')
        expect(warn).toHaveBeenCalledWith('Warning: Unrecognized genome undefined. Using hg38.')
        expect(resolveGenomeAssembly('mm10', 'hg38')).toBe('mm10')
    })

    it("normalizes ENCODE's GRC names, ignoring case", () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        expect(resolveGenomeAssembly('GRCh38')).toBe('hg38')
        expect(resolveGenomeAssembly('grch38')).toBe('hg38')
        expect(resolveGenomeAssembly('GRCh37')).toBe('hg19')
        expect(warn).not.toHaveBeenCalled()
    })

    // CNDB headers name no genome; a launch can name one (#160).
    describe("with a caller's genome", () => {

        it('uses the caller genome when the header names none, without warning', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
            expect(resolveGenomeAssembly(undefined, 'hg38', 'mm10')).toBe('mm10')
            expect(resolveGenomeAssembly(undefined, 'hg38', 'GRCh38')).toBe('hg38')
            expect(warn).not.toHaveBeenCalled()
        })

        it('prefers a genome the header names and Spacewalk recognizes', () => {
            expect(resolveGenomeAssembly('hg19', 'hg38', 'mm10')).toBe('hg19')
        })

        it('falls back and warns, naming the caller genome, when it is unknown', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
            expect(resolveGenomeAssembly(undefined, 'hg38', 'foo')).toBe('hg38')
            expect(warn).toHaveBeenCalledWith('Warning: Unrecognized genome foo. Using hg38.')
        })
    })
})
