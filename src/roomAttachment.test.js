import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventDispatcher, Vector3 } from 'three'
import ViewerSettings from './viewerSettings.js'
import HighlightController from './highlightController.js'
import { attachViewerToRoom } from './roomAttachment.js'

// Invisible bookkeeping between a Viewer and its Room: what a state makes the page
// do, what a hand change proposes, what gets reported. The real attachRemote runs
// over a fake socket, so the assertions are the messages on the wire. What the page
// then looks like is checked by eye.

vi.mock('./guiManager.js', () => ({
    default: {
        updateRenderStyleWidgetState: vi.fn(),
        updateStructureAppearanceWidgetState: vi.fn(),
    },
}))

vi.mock('./ballAndStick.js', () => ({ default: { renderStyle: 'render-style-ball-stick' } }))
vi.mock('./ribbon.js', () => ({ default: { renderStyle: 'render-style-ribbon' } }))

vi.mock('./utils/utils.js', () => ({ withSpinner: fn => fn() }))

const URL_A = 'https://host/a.sw'

function roomState(overrides = {}) {
    return {
        ensemble: null,
        renderStyle: 'ball-and-stick',
        structureAppearance: appearance(),
        viewerSettings: new ViewerSettings().get(),
        ...overrides,
    }
}

function appearance(overrides = {}) {
    return {
        ballRadiusIndex: 5,
        stickRadiusIndex: 5,
        sticksVisible: true,
        pointSizeRadiusFraction: null,
        pointOpacity: 0.375,
        colorRamp: 'ramp',
        isCircular: false,
        ...overrides,
    }
}

function ensemble(overrides = {}) {
    return { url: URL_A, groupKey: null, traceKey: null, kind: null, ...overrides }
}

const GROUP_KEYS = [ 'g1', 'g2', 'g3' ]

// What a datasource holds once it has opened an ensemble: its group keys, and the
// group it opened, which is its default when none is named.
function openedDatasource(groupKey, defaultGroupKey = GROUP_KEYS[ 0 ]) {
    return { isPointCloud: false, ensembleGroupKeys: [ ...GROUP_KEYS ], currentEnsembleGroupKey: groupKey ?? defaultGroupKey }
}

class FakeRig extends EventDispatcher {
    object = { position: new Vector3(1, 2, 3) }
    target = new Vector3(0, 0, 0)
    resetCamera = vi.fn()
    setPose = vi.fn((position, target) => {
        this.object.position.copy(position)
        this.target.copy(target)
    })
    // What a step does before the hand change is reported: frame the new trace.
    frames(center) {
        this.setPose(new Vector3(center.x, center.y, center.z + 100), center)
    }
    orbitTo(x) {
        this.dispatchEvent({ type: 'start' })
        this.object.position.x = x
        this.dispatchEvent({ type: 'change' })
        this.dispatchEvent({ type: 'end' })
    }
}

function fakeViewer() {
    const viewer = {
        ensembleManager: { datasource: undefined },
        sceneManager: {
            renderStyle: undefined,
            structureAppearance: appearance(),
            setStructureAppearance: vi.fn(),
            applyStructureAppearance: vi.fn(function (value) { this.structureAppearance = value }),
            configureRenderStyle: vi.fn(function (style) { this.renderStyle = style }),
            highlightController: new HighlightController(),
        },
        ensembleIngestionController: {
            ingestEnsemblePath: vi.fn(async (url, traceKey, groupKey) => { viewer.ensembleManager.datasource = openedDatasource(groupKey) }),
            ingestEnsembleGroup: vi.fn(async groupKey => { viewer.ensembleManager.datasource.currentEnsembleGroupKey = groupKey }),
        },
        traceSelector: { selectTrace: vi.fn(async () => {}) },
        trackColoring: { draw: vi.fn(async () => undefined) },
        cameraLightingRig: new FakeRig(),
        viewerSettings: new ViewerSettings(),
    }
    return viewer
}

function attached(viewer, options = {}) {
    const sockets = []
    const createSocket = url => {
        const socket = {
            url,
            readyState: 1,
            sent: [],
            send(data) { this.sent.push(JSON.parse(data)) },
            close() {},
        }
        sockets.push(socket)
        return socket
    }
    const onStatus = vi.fn()
    const remote = attachViewerToRoom(viewer, { server: 'http://localhost:8787', room: 'ROOM', createSocket, onStatus, ...options })
    const socket = sockets[0]
    socket.onopen()
    const room = {
        socket,
        // A state from the Room, settled: drawn and reported.
        async sends(state, version = 1, loaded = null) {
            socket.onmessage({ data: JSON.stringify({ type: 'state', version, state, loaded }) })
            await vi.advanceTimersByTimeAsync(0)
        },
        // Any other message from the Room.
        tells(message) {
            socket.onmessage({ data: JSON.stringify(message) })
        },
        sentOf: type => socket.sent.filter(message => type === message.type),
        realized: () => socket.sent.filter(({ type }) => 'realized' === type),
        proposals: () => socket.sent.filter(({ type }) => 'propose' === type).map(({ proposal }) => proposal),
        remote,
        onStatus,
    }
    return room
}

describe('attachViewerToRoom', () => {

    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('joins the Room over a WebSocket on the server', () => {
        const { socket } = attached(fakeViewer(), { server: 'https://mcp.example' })
        expect(socket.url).toBe('wss://mcp.example/ws?room=ROOM')
        expect(socket.sent[0]).toMatchObject({ type: 'join' })
    })

    describe('drawing a state', () => {

        it('reports an empty Room drawn, with no kind and no groups', async () => {
            const room = attached(fakeViewer())
            await room.sends(roomState())
            expect(room.realized()).toEqual([{ type: 'realized', version: 1, kind: null, groupKey: null, groupKeys: null, result: { outcome: 'drawn' } }])
        })

        it('reports the group a load that names none opened, and every group key', async () => {
            const room = attached(fakeViewer())
            await room.sends(roomState({ ensemble: ensemble() }))
            expect(room.realized()[0]).toMatchObject({ groupKey: 'g1', groupKeys: [ 'g1', 'g2', 'g3' ] })
        })

        it('reports the default group the datasource opened, which need not be the first key', async () => {
            const viewer = fakeViewer()
            // As a CNDB does: the lowest replica of the first chromosome.
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async (url, traceKey, groupKey) => {
                viewer.ensembleManager.datasource = openedDatasource(groupKey, 'g2')
            })
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            expect(room.realized()[0]).toMatchObject({ groupKey: 'g2', groupKeys: [ 'g1', 'g2', 'g3' ] })
        })

        it('neither loads nor ingests again when the Room names the group the page opened', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            await room.sends(roomState({ ensemble: ensemble({ groupKey: 'g1' }) }))
            expect(viewer.ensembleIngestionController.ingestEnsemblePath).toHaveBeenCalledTimes(1)
            expect(viewer.ensembleIngestionController.ingestEnsembleGroup).not.toHaveBeenCalled()
            expect(viewer.traceSelector.selectTrace).not.toHaveBeenCalled()
            expect(room.realized()[1]).toMatchObject({ groupKey: 'g1', result: { outcome: 'drawn' } })
        })

        it('reports the group it changes to', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            await room.sends(roomState({ ensemble: ensemble({ groupKey: 'g3' }) }), 2)
            expect(room.realized()[1]).toMatchObject({ groupKey: 'g3', groupKeys: [ 'g1', 'g2', 'g3' ] })
        })

        it('goes back to the default group it opened when a load of what is shown names none', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            await room.sends(roomState({ ensemble: ensemble({ groupKey: 'g3' }) }), 2)
            await room.sends(roomState({ ensemble: ensemble() }), 3, { version: 3, camera: null })
            expect(viewer.ensembleIngestionController.ingestEnsembleGroup).toHaveBeenLastCalledWith('g1')
            expect(room.realized()[2]).toMatchObject({ groupKey: 'g1' })
        })

        it('reports no groups for a load that failed, even with another ensemble still shown', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => { throw new Error('404') })
            await room.sends(roomState({ ensemble: ensemble({ url: 'https://host/b.sw' }) }), 2)
            expect(room.realized()[1]).toMatchObject({ kind: null, groupKey: null, groupKeys: null, result: { outcome: 'failed' } })
        })

        it('loads whole the ensemble it showed before a load that failed, and reports that ensemble\'s group', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            const ingestA = viewer.ensembleIngestionController.ingestEnsemblePath
            // The failed load swapped the datasource before it threw.
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => {
                viewer.ensembleManager.datasource = { isPointCloud: false, ensembleGroupKeys: [ 'b1' ], currentEnsembleGroupKey: 'b1' }
                throw new Error('no trace 9')
            })
            await room.sends(roomState({ ensemble: ensemble({ url: 'https://host/b.sw', traceKey: '9' }) }), 2)
            viewer.ensembleIngestionController.ingestEnsemblePath = ingestA
            await room.sends(roomState({ ensemble: ensemble() }), 3)
            expect(ingestA).toHaveBeenCalledTimes(2)
            expect(room.realized()[2]).toMatchObject({ groupKey: 'g1', groupKeys: [ 'g1', 'g2', 'g3' ] })
        })

        it('loads the ensemble, with the first trace by default, and reports its kind', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            expect(viewer.ensembleIngestionController.ingestEnsemblePath).toHaveBeenCalledWith(URL_A, '0', undefined, undefined)
            expect(room.realized()[0]).toMatchObject({ kind: 'trace', result: { outcome: 'drawn' } })
        })

        it('reports a point cloud', async () => {
            const viewer = fakeViewer()
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => { viewer.ensembleManager.datasource = { isPointCloud: true } })
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            expect(room.realized()[0].kind).toBe('point-cloud')
        })

        it('reports a load that fails once, without fetching it again, and draws the rest of later states', async () => {
            const viewer = fakeViewer()
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => { throw new Error('404') })
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            await room.sends(roomState({ ensemble: ensemble(), structureAppearance: appearance({ ballRadiusIndex: 8 }) }), 2)
            expect(room.realized()[0]).toMatchObject({ kind: null, result: { outcome: 'failed', reason: '404' } })
            expect(room.realized()[1]).toMatchObject({ kind: null, result: { outcome: 'drawn' } })
            expect(viewer.ensembleIngestionController.ingestEnsemblePath).toHaveBeenCalledTimes(1)
            expect(viewer.sceneManager.structureAppearance.ballRadiusIndex).toBe(8)
        })

        it('does not report the kind of the ensemble still shown after another fails to load', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => { throw new Error('404') })
            await room.sends(roomState({ ensemble: ensemble({ url: 'https://host/b.sw' }) }), 2)
            await room.sends(roomState({ ensemble: ensemble({ url: 'https://host/b.sw' }) }), 3)
            expect(room.realized()[2].kind).toBe(null)
        })

        it('leaves viewer settings it already shows alone', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            const receive = vi.spyOn(viewer.viewerSettings, 'receive')
            await room.sends(roomState())
            expect(receive).not.toHaveBeenCalled()
        })

        it('a resync of what is shown redraws nothing', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            const state = roomState({ ensemble: ensemble() })
            const loaded = { version: 1, camera: { position: { x: 9, y: 9, z: 9 }, target: { x: 0, y: 0, z: 0 } } }
            await room.sends(state, 1, loaded)
            viewer.cameraLightingRig.setPose.mockClear()
            await room.sends(state, 1, loaded)
            expect(viewer.ensembleIngestionController.ingestEnsemblePath).toHaveBeenCalledTimes(1)
            expect(viewer.traceSelector.selectTrace).not.toHaveBeenCalled()
            expect(viewer.cameraLightingRig.setPose).not.toHaveBeenCalled()
            expect(room.realized()).toHaveLength(2)
        })

        it('steps to another trace without loading again', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            await room.sends(roomState({ ensemble: ensemble({ traceKey: '12' }) }), 2)
            expect(viewer.traceSelector.selectTrace).toHaveBeenCalledWith(12)
            expect(viewer.ensembleIngestionController.ingestEnsemblePath).toHaveBeenCalledTimes(1)
        })

        it('chooses another group, whose trace is its default', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble({ traceKey: '12' }) }))
            await room.sends(roomState({ ensemble: ensemble({ groupKey: 'g2' }) }), 2)
            expect(viewer.ensembleIngestionController.ingestEnsembleGroup).toHaveBeenCalledWith('g2')
            expect(viewer.traceSelector.selectTrace).not.toHaveBeenCalled()
        })

        it('loads whole a group and trace that change together', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            await room.sends(roomState({ ensemble: ensemble({ groupKey: 'g2', traceKey: '3' }) }), 2)
            expect(viewer.ensembleIngestionController.ingestEnsemblePath).toHaveBeenLastCalledWith(URL_A, '3', 'g2', undefined)
        })

        it('applies structure appearance and viewer settings to what is shown', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            const settings = roomState().viewerSettings
            settings.gnomon.visible = true
            await room.sends(roomState({ structureAppearance: appearance({ ballRadiusIndex: 8 }), viewerSettings: settings }))
            expect(viewer.sceneManager.structureAppearance.ballRadiusIndex).toBe(8)
            expect(viewer.viewerSettings.get().gnomon.visible).toBe(true)
        })

        it('changes the render style', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            await room.sends(roomState({ ensemble: ensemble(), renderStyle: 'ribbon' }), 2)
            expect(viewer.sceneManager.renderStyle).toBe('render-style-ribbon')
        })

        it('a point cloud keeps being one, and reports a new render style as failed', async () => {
            const viewer = fakeViewer()
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => { viewer.ensembleManager.datasource = { isPointCloud: true } })
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble(), renderStyle: 'ribbon' }))
            expect(room.realized()[0].result.outcome).toBe('drawn')
            await room.sends(roomState({ ensemble: ensemble(), renderStyle: 'ball-and-stick' }), 2)
            expect(room.realized()[1]).toMatchObject({ kind: 'point-cloud', result: { outcome: 'failed' } })
            expect(viewer.sceneManager.configureRenderStyle).not.toHaveBeenCalled()
        })
    })

    describe('track coloring', () => {

        const subcompartments = { url: 'https://host/sub.bed.gz', name: 'Subcompartments' }

        it('hands the state\'s track coloring to the Viewer once the ensemble is drawn', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble(), structureAppearance: appearance({ trackColoring: subcompartments }) }))
            expect(viewer.trackColoring.draw).toHaveBeenCalledWith(subcompartments)
            expect(room.realized()[0]).toMatchObject({ groupKey: 'g1', result: { outcome: 'drawn' } })
        })

        it('reads a state without track coloring, as from an older Room, as none', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            expect(viewer.trackColoring.draw).toHaveBeenCalledWith(null)
        })

        it('reports a track it cannot read as a failed draw, with the reason', async () => {
            const viewer = fakeViewer()
            viewer.trackColoring.draw = vi.fn(async () => 'The track Subcompartments could not color the ensemble: 404')
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble(), structureAppearance: appearance({ trackColoring: subcompartments }) }))
            expect(room.realized()[0]).toMatchObject({ groupKey: 'g1', result: { outcome: 'failed', reason: 'The track Subcompartments could not color the ensemble: 404' } })
        })

        it('leaves track coloring alone while the ensemble cannot be shown', async () => {
            const viewer = fakeViewer()
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => { throw new Error('404') })
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble(), structureAppearance: appearance({ trackColoring: subcompartments }) }))
            expect(viewer.trackColoring.draw).not.toHaveBeenCalled()
            expect(room.realized()[0]).toMatchObject({ result: { outcome: 'failed', reason: '404' } })
        })
    })

    describe('a load\'s camera pose', () => {

        const pose = { position: { x: 9, y: 8, z: 7 }, target: { x: 1, y: 1, z: 1 } }

        it('is put on the rig after the ensemble loads', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }), 1, { version: 1, camera: pose })
            expect(viewer.cameraLightingRig.object.position.toArray()).toEqual([ 9, 8, 7 ])
            expect(viewer.cameraLightingRig.target.toArray()).toEqual([ 1, 1, 1 ])
        })

        it('is acted on once: a later state of that load leaves the camera alone', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }), 1, { version: 1, camera: pose })
            viewer.cameraLightingRig.setPose.mockClear()
            await room.sends(roomState({ ensemble: ensemble() }), 2, { version: 1, camera: null })
            expect(viewer.cameraLightingRig.setPose).not.toHaveBeenCalled()
            expect(viewer.cameraLightingRig.resetCamera).not.toHaveBeenCalled()
        })

        it('is put on the rig by a load of what is already shown, which does not rebuild', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }), 1, { version: 1, camera: null })
            await room.sends(roomState({ ensemble: ensemble() }), 2, { version: 2, camera: pose })
            expect(viewer.ensembleIngestionController.ingestEnsemblePath).toHaveBeenCalledTimes(1)
            expect(viewer.cameraLightingRig.object.position.toArray()).toEqual([ 9, 8, 7 ])
            expect(viewer.cameraLightingRig.resetCamera).not.toHaveBeenCalled()
        })

        it('that is absent frames a load of what is already shown', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }), 1, { version: 1, camera: null })
            expect(viewer.cameraLightingRig.resetCamera).not.toHaveBeenCalled()
            await room.sends(roomState({ ensemble: ensemble() }), 2, { version: 2, camera: null })
            expect(viewer.cameraLightingRig.resetCamera).toHaveBeenCalledTimes(1)
        })

        it('does not move the camera while a person is holding it', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.cameraLightingRig.dispatchEvent({ type: 'start' })
            await room.sends(roomState({ ensemble: ensemble() }), 2, { version: 2, camera: pose })
            expect(viewer.cameraLightingRig.setPose).not.toHaveBeenCalled()
        })

        it('skipped for a person holding the camera is not applied after they let go', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.cameraLightingRig.dispatchEvent({ type: 'start' })
            await room.sends(roomState({ ensemble: ensemble() }), 2, { version: 2, camera: pose })
            viewer.cameraLightingRig.dispatchEvent({ type: 'end' })
            await vi.advanceTimersByTimeAsync(500)
            await room.sends(roomState({ ensemble: ensemble() }), 2, { version: 2, camera: pose })
            expect(viewer.cameraLightingRig.setPose).not.toHaveBeenCalled()
        })

        it('is not acted on by a Viewer that failed to draw the load', async () => {
            const viewer = fakeViewer()
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => { throw new Error('no') })
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }), 1, { version: 1, camera: pose })
            expect(viewer.cameraLightingRig.setPose).not.toHaveBeenCalled()
        })

        it('is not acted on by a resync of a load that failed to draw', async () => {
            const viewer = fakeViewer()
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => { throw new Error('no') })
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }), 1, { version: 1, camera: pose })
            await room.sends(roomState({ ensemble: ensemble() }), 1, { version: 1, camera: pose })
            expect(viewer.cameraLightingRig.setPose).not.toHaveBeenCalled()
        })

        it('that is absent does not frame on a resync of a load that failed to draw', async () => {
            const viewer = fakeViewer()
            viewer.ensembleIngestionController.ingestEnsemblePath = vi.fn(async () => { throw new Error('no') })
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }), 1, { version: 1, camera: null })
            await room.sends(roomState({ ensemble: ensemble() }), 1, { version: 1, camera: null })
            expect(viewer.cameraLightingRig.resetCamera).not.toHaveBeenCalled()
        })
    })

    describe('the camera, which the rig owns', () => {

        const camera = { position: { x: 9, y: 8, z: 7 }, target: { x: 1, y: 1, z: 1 } }
        const place = { url: URL_A, groupKey: 'g1', traceKey: '0' }

        async function showing() {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            return { viewer, room, rig: viewer.cameraLightingRig }
        }

        it('answers the Room with a reading of the rig, as it stands now', async () => {
            const { room, rig } = await showing()
            rig.object.position.x = 50
            room.tells({ type: 'ask-camera', requestId: 'a' })
            expect(room.sentOf('camera-answer')).toEqual([{
                type: 'camera-answer',
                requestId: 'a',
                pose: { place, camera: { position: { x: 50, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 } } },
            }])
        })

        it('answers with no pose when nothing is shown', () => {
            const room = attached(fakeViewer())
            room.tells({ type: 'ask-camera', requestId: 'a' })
            expect(room.sentOf('camera-answer')).toEqual([{ type: 'camera-answer', requestId: 'a', pose: null }])
        })

        it('shares a reading of the rig when another Viewer wants it', async () => {
            const { room } = await showing()
            room.tells({ type: 'share-camera' })
            expect(room.sentOf('camera-shared')).toEqual([{
                type: 'camera-shared',
                place,
                camera: { position: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 } },
            }])
        })

        it('follows another Viewer\'s pose in the place it shows', async () => {
            const { room, rig } = await showing()
            room.tells({ type: 'camera-moved', place: { ...place, traceKey: null }, camera })
            expect(rig.object.position.toArray()).toEqual([ 9, 8, 7 ])
        })

        it('drops a pose at the Room\'s unnamed default, read before the Room named the group', async () => {
            const { room, rig } = await showing()
            room.tells({ type: 'camera-moved', place: { ...place, groupKey: null }, camera })
            expect(rig.setPose).not.toHaveBeenCalled()
        })

        it('drops a pose for any other place', async () => {
            const { room, rig } = await showing()
            room.tells({ type: 'camera-moved', place: { ...place, traceKey: '6' }, camera })
            expect(rig.setPose).not.toHaveBeenCalled()
        })

        it('drops a pose while a person is holding it', async () => {
            const { room, rig } = await showing()
            rig.dispatchEvent({ type: 'start' })
            room.tells({ type: 'camera-moved', place, camera })
            expect(rig.setPose).not.toHaveBeenCalled()
        })

        it('skips a pose the rig already has', async () => {
            const { room, rig } = await showing()
            room.tells({ type: 'camera-moved', place, camera: { position: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 } } })
            expect(rig.setPose).not.toHaveBeenCalled()
        })

        it('drops a pose with nothing shown', () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            room.tells({ type: 'camera-moved', place, camera })
            expect(viewer.cameraLightingRig.setPose).not.toHaveBeenCalled()
        })

        it('does not frame when told to reset while a person is holding it', async () => {
            const { room, rig } = await showing()
            rig.dispatchEvent({ type: 'start' })
            room.tells({ type: 'reset-camera' })
            expect(rig.resetCamera).not.toHaveBeenCalled()
        })

        it('frames when told to reset, and confirms if the Room asked', async () => {
            const { room, rig } = await showing()
            room.tells({ type: 'reset-camera', requestId: 'r' })
            expect(rig.resetCamera).toHaveBeenCalledTimes(1)
            expect(room.sentOf('camera-reset-done')).toEqual([{ type: 'camera-reset-done', requestId: 'r' }])
        })

        it('wants the holder\'s pose after joining, and after every rebuild', async () => {
            const { room } = await showing()
            expect(room.sentOf('want-camera')).toHaveLength(1)
            await room.sends(roomState({ ensemble: ensemble({ traceKey: '2' }) }), 2)
            expect(room.sentOf('want-camera')).toHaveLength(2)
            await room.sends(roomState({ ensemble: ensemble({ traceKey: '2' }), renderStyle: 'ribbon' }), 3)
            expect(room.sentOf('want-camera')).toHaveLength(2)
        })

        it('wants the holder\'s pose after a reconnect, keeping its own until told', async () => {
            const { room, rig } = await showing()
            room.socket.onopen()
            await room.sends(roomState({ ensemble: ensemble() }))
            expect(room.sentOf('want-camera')).toHaveLength(2)
            expect(rig.setPose).not.toHaveBeenCalled()
            expect(rig.resetCamera).not.toHaveBeenCalled()
        })

        it('is proposed to nobody: a state carries no pose, and an orbit makes no proposal', async () => {
            const { room, rig } = await showing()
            rig.orbitTo(50)
            await vi.advanceTimersByTimeAsync(500)
            expect(room.proposals()).toEqual([])
        })
    })

    describe('the highlight, which the Room relays and nobody keeps', () => {

        const place = { url: URL_A, groupKey: 'g1', traceKey: '0' }
        const pointed = [ { index: 3, interpolant: 0.3 } ]
        const theirs = [ { index: 7, interpolant: 0.7 } ]

        async function showing() {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            return { viewer, room, highlight: viewer.sceneManager.highlightController }
        }

        it('sends a local highlight, and its clear, with the place shown', async () => {
            const { room, highlight } = await showing()
            highlight.set(pointed, 'navigator')
            highlight.clear('navigator')
            await vi.advanceTimersByTimeAsync(100)
            expect(room.sentOf('highlighted')).toEqual([
                { type: 'highlighted', place, selection: pointed },
                { type: 'highlighted', place, selection: [] },
            ])
        })

        it('sends nothing with nothing shown', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            viewer.sceneManager.highlightController.set(pointed, 'navigator')
            await vi.advanceTimersByTimeAsync(100)
            expect(room.sentOf('highlighted')).toEqual([])
        })

        it('draws another Viewer\'s highlight in the place shown, and does not send it back', async () => {
            const { room, highlight } = await showing()
            room.tells({ type: 'highlight-moved', place: { ...place, traceKey: null }, selection: theirs })
            await vi.advanceTimersByTimeAsync(100)
            expect(highlight.selection).toEqual(theirs)
            expect(room.sentOf('highlighted')).toEqual([])
        })

        it('clears another Viewer\'s highlight on an empty selection', async () => {
            const { room, highlight } = await showing()
            room.tells({ type: 'highlight-moved', place, selection: theirs })
            room.tells({ type: 'highlight-moved', place, selection: [] })
            expect(highlight.selection).toEqual([])
        })

        it('drops a highlight for any other place', async () => {
            const { room, highlight } = await showing()
            room.tells({ type: 'highlight-moved', place: { ...place, traceKey: '5' }, selection: theirs })
            expect(highlight.selection).toEqual([])
        })

        it('clears another Viewer\'s highlight on a step by hand', async () => {
            const { viewer, room, highlight } = await showing()
            room.tells({ type: 'highlight-moved', place, selection: theirs })
            viewer.onHandChange({ type: 'trace', index: 4 })
            expect(highlight.selection).toEqual([])
        })

        it('clears another Viewer\'s highlight on a step the Room draws', async () => {
            const { room, highlight } = await showing()
            room.tells({ type: 'highlight-moved', place, selection: theirs })
            await room.sends(roomState({ ensemble: ensemble({ traceKey: '4' }) }), 2)
            expect(highlight.selection).toEqual([])
        })

    })

    describe('a hand change', () => {

        it('of the trace is proposed, and its echo redraws nothing', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.onHandChange({ type: 'trace', index: 7 })
            expect(room.proposals()).toEqual([{ type: 'select-trace', key: '7' }])
            await room.sends(roomState({ ensemble: ensemble({ traceKey: '7' }) }), 2)
            expect(viewer.traceSelector.selectTrace).not.toHaveBeenCalled()
        })

        it('of the trace sends no pose, and leaves the framing the step did', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            const rig = viewer.cameraLightingRig
            rig.orbitTo(50)
            await vi.advanceTimersByTimeAsync(500)
            rig.frames(new Vector3(101, 1, 1))
            rig.setPose.mockClear()
            room.socket.sent.length = 0

            viewer.onHandChange({ type: 'trace', index: 7 })
            await room.sends(roomState({ ensemble: ensemble({ traceKey: '7' }) }), 2)

            expect(room.proposals()).toEqual([{ type: 'select-trace', key: '7' }])
            expect(room.sentOf('camera-released')).toEqual([])
            expect(room.sentOf('camera-reset')).toEqual([])
            expect(rig.setPose).not.toHaveBeenCalled()
            expect(rig.resetCamera).not.toHaveBeenCalled()
            expect(rig.object.position.toArray()).toEqual([ 101, 1, 101 ])
        })

        it('of the trace while the camera settles does not release the orbit, or the framing', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            const rig = viewer.cameraLightingRig

            rig.orbitTo(50)
            rig.frames(new Vector3(101, 1, 1))
            viewer.onHandChange({ type: 'trace', index: 7 })
            rig.dispatchEvent({ type: 'change' })

            await vi.advanceTimersByTimeAsync(500)
            expect(room.proposals()).toEqual([{ type: 'select-trace', key: '7' }])
            expect(room.sentOf('camera-released')).toEqual([])
        })

        it('orbiting after a step releases the pose, at the new trace', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            const rig = viewer.cameraLightingRig

            rig.orbitTo(50)
            viewer.onHandChange({ type: 'trace', index: 7 })
            rig.orbitTo(60)

            await vi.advanceTimersByTimeAsync(500)
            expect(room.sentOf('camera-released')).toEqual([{
                type: 'camera-released',
                place: { url: URL_A, groupKey: 'g1', traceKey: '7' },
                camera: { position: { x: 60, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 } },
            }])
        })

        it('that a resync contradicts is put back', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.onHandChange({ type: 'trace', index: 7 })
            await room.sends(roomState({ ensemble: ensemble() }), 1)
            expect(viewer.traceSelector.selectTrace).toHaveBeenCalledWith(0)
        })

        it('of the render style is proposed in the Room\'s terms', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.sceneManager.renderStyle = 'render-style-ribbon'
            viewer.onHandChange({ type: 'render-style', style: 'render-style-ribbon' })
            expect(room.proposals()).toEqual([{ type: 'set-render-style', style: 'ribbon' }])
        })

        it('of structure appearance proposes only what changed, once the gesture ends', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState())
            viewer.sceneManager.structureAppearance = appearance({ ballRadiusIndex: 6 })
            viewer.onHandChange({ type: 'structure-appearance' })
            viewer.sceneManager.structureAppearance = appearance({ ballRadiusIndex: 7, sticksVisible: false })
            viewer.onHandChange({ type: 'structure-appearance' })
            expect(room.proposals()).toEqual([])
            await vi.advanceTimersByTimeAsync(300)
            expect(room.proposals()).toEqual([{ type: 'set-structure-appearance', patch: { ballRadiusIndex: 7, sticksVisible: false } }])
        })

        it('of the structure appearance a ramp the build lacks fell back from is not news', async () => {
            const viewer = fakeViewer()
            viewer.sceneManager.applyStructureAppearance = vi.fn(function (value) { this.structureAppearance = { ...value, colorRamp: 'default' } })
            const room = attached(viewer)
            await room.sends(roomState({ structureAppearance: appearance({ colorRamp: 'unknown' }) }))
            viewer.sceneManager.structureAppearance = { ...viewer.sceneManager.structureAppearance, ballRadiusIndex: 6 }
            viewer.onHandChange({ type: 'structure-appearance' })
            await vi.advanceTimersByTimeAsync(300)
            expect(room.proposals()).toEqual([{ type: 'set-structure-appearance', patch: { ballRadiusIndex: 6 } }])
        })

        it('of viewer settings proposes the change, and the Room becomes their store', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState())
            viewer.viewerSettings.update({ gnomon: { visible: true } })
            await vi.advanceTimersByTimeAsync(300)
            expect(room.proposals()).toEqual([{ type: 'set-viewer-settings', patch: { gnomon: { visible: true } } }])
        })

        it('that the Room sends back in viewer settings does not propose again', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            const settings = roomState().viewerSettings
            settings.gnomon.visible = true
            await room.sends(roomState({ viewerSettings: settings }))
            await vi.advanceTimersByTimeAsync(300)
            expect(room.proposals()).toEqual([])
        })

        it('to the camera says the Viewer took hold at once, and releases once it has settled, drift included', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            const rig = viewer.cameraLightingRig
            rig.orbitTo(50)
            expect(room.sentOf('took-camera')).toHaveLength(1)
            await vi.advanceTimersByTimeAsync(100)
            expect(room.sentOf('camera-released')).toEqual([])
            rig.object.position.x = 60
            rig.dispatchEvent({ type: 'change' })
            await vi.advanceTimersByTimeAsync(500)
            expect(room.sentOf('camera-released')).toMatchObject([{ camera: { position: { x: 60, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 } } }])
        })

        it('to the camera does not wait out drift too small to see', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            const rig = viewer.cameraLightingRig
            rig.orbitTo(50)
            for (let i = 0; i < 10; i++) {
                await vi.advanceTimersByTimeAsync(100)
                rig.object.position.x += 1e-6
                rig.dispatchEvent({ type: 'change' })
            }
            expect(room.sentOf('camera-released')).toHaveLength(1)
        })

        it('a click on the canvas takes hold and releases, for everyone to end on the last release', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.cameraLightingRig.dispatchEvent({ type: 'start' })
            viewer.cameraLightingRig.dispatchEvent({ type: 'end' })
            await vi.advanceTimersByTimeAsync(500)
            expect(room.sentOf('took-camera')).toHaveLength(1)
            expect(room.sentOf('camera-released')).toHaveLength(1)
            expect(room.proposals()).toEqual([])
        })

        it('a change the page makes to the camera itself tells nobody', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.cameraLightingRig.dispatchEvent({ type: 'change' })
            await vi.advanceTimersByTimeAsync(500)
            expect(room.sentOf('took-camera')).toEqual([])
            expect(room.sentOf('camera-released')).toEqual([])
        })

        it('of the home button tells the Room, which tells the others', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.onHandChange({ type: 'camera-reset' })
            expect(room.sentOf('camera-reset')).toEqual([{ type: 'camera-reset' }])
            expect(room.proposals()).toEqual([])
        })

        it('of the home button while the camera settles does not release the framing as a pose', async () => {
            const viewer = fakeViewer()
            const room = attached(viewer)
            await room.sends(roomState({ ensemble: ensemble() }))
            viewer.cameraLightingRig.orbitTo(50)
            await vi.advanceTimersByTimeAsync(100)
            viewer.onHandChange({ type: 'camera-reset' })
            await vi.advanceTimersByTimeAsync(500)
            expect(room.sentOf('camera-reset')).toHaveLength(1)
            expect(room.sentOf('camera-released')).toEqual([])
        })
    })

    it('passes the Room letting it go on to the page', async () => {
        const room = attached(fakeViewer())
        room.socket.onmessage({ data: JSON.stringify({ type: 'error', code: 'room-expired' }) })
        expect(room.onStatus).toHaveBeenCalledWith(expect.objectContaining({ type: 'ended', message: 'This Room has expired.' }))
    })
})
