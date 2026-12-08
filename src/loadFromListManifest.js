// The Load From List manifest: a curated JSON { groups: [ { label, files } ] }
// at the root of the Cloudflare R2 bucket, served no-cache. Add a hosted .sw to
// the picker by editing that file and re-uploading it, with no app change or
// rebuild. Its ENCODE entries also name each CNDB's companions
// (cndb-companion-offer.md). See development-notes/cloudflare-storage/.
const LOAD_FROM_LIST_MANIFEST_URL = 'https://pub-398373e8d1204c57beab2ae62ef6cc91.r2.dev/load-from-list.json'

let pending

// The manifest's groups, fetched on first use and kept for the session. A
// failed fetch is not kept, so the next caller tries again.
function fetchLoadFromListGroups() {
    pending ??= (async () => {
        const response = await fetch(LOAD_FROM_LIST_MANIFEST_URL)
        if (!response.ok) {
            throw new Error(`${ response.status } ${ response.statusText }`)
        }
        const { groups } = await response.json()
        return groups
    })()
    pending.catch(() => { pending = undefined })
    return pending
}

export { LOAD_FROM_LIST_MANIFEST_URL, fetchLoadFromListGroups }
