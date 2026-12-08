// The ensemble catalog (CONTEXT.md), opened by the Load From List menu item: a
// curated JSON { groups: [ { label, files } ] }, one group per catalog section,
// at the root of the Cloudflare R2 bucket, served no-cache. Add a hosted .sw to
// the picker by editing that file and re-uploading it, with no app change or
// rebuild. Its ENCODE entries also name each CNDB's companions
// (cndb-companion-offer.md). See development-notes/cloudflare-storage/.
const ENSEMBLE_CATALOG_URL = 'https://pub-398373e8d1204c57beab2ae62ef6cc91.r2.dev/load-from-list.json'

let pending

// The catalog sections, fetched on first use and kept for the session. A
// failed fetch is not kept, so the next caller tries again.
function fetchCatalogSections() {
    pending ??= (async () => {
        const response = await fetch(ENSEMBLE_CATALOG_URL)
        if (!response.ok) {
            throw new Error(`${ response.status } ${ response.statusText }`)
        }
        const { groups } = await response.json()
        return groups
    })()
    pending.catch(() => { pending = undefined })
    return pending
}

export { ENSEMBLE_CATALOG_URL, fetchCatalogSections }
