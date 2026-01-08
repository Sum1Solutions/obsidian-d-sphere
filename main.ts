import { App, Plugin, PluginSettingTab, Setting, WorkspaceLeaf, ItemView, TFile, TFolder } from 'obsidian';
import * as THREE from 'three';

const VIEW_TYPE_DSPHERE = 'd-sphere-view';

interface DSphereSettings {
	nodeSize: number;
	autoRotate: boolean;
	showOrphans: boolean;
	colorMode: 'folder' | 'd-level' | 'connections';
	viewMode: 'inside' | 'outside';  // inside = being, outside = observing
	showTrilaterals: boolean;  // show triangular faces where meaning lives
}

const DEFAULT_SETTINGS: DSphereSettings = {
	nodeSize: 0.08,
	autoRotate: true,
	showOrphans: true,
	colorMode: 'd-level',  // Default to D-level coloring for D-Theory work
	viewMode: 'inside',    // Default to being, not trying to observe from outside
	showTrilaterals: false // Off by default — can be overwhelming
};

// D-level mapping based on folder structure (matches dstack_visualizer.py)
const D_LEVEL_MAP: Record<string, number> = {
	'framework': 1,      // Ground level - core axioms
	'depth': 3,          // 3D - physics, clinical, speculation
	'drafts': 4,         // 4D - rotation around topics
	'rotation': 4,       // 4D - explicit rotation dimension
	'research': 3,       // 3D - investigation
	'output': 5,         // 5D - sessions, archive
	'infra': 2,          // 2D - infrastructure
	'tools': 2,          // 2D - utilities
	'apps': 3,           // 3D - applications
	'contracts': 3,      // 3D - HAX contracts
	'about': 1,          // 1D - meta info
	'versions': 4,       // 4D - temporal d-stack
	'NOW': 4,            // 4D - current brane
	'inbox': 0,          // 0D - undifferentiated input
	'review': 1,         // 1D - first distinction
};

// D-level colors: purple gradient from 0D (dark) to 6D (bright)
const D_LEVEL_COLORS: Record<number, number> = {
	0: 0x1a0a2e,  // 0D - deep purple (source)
	1: 0x2d1b4e,  // 1D - dark purple
	2: 0x4a2c7a,  // 2D - purple
	3: 0x6b3fa0,  // 3D - medium purple
	4: 0x9b4dca,  // 4D - bright purple (consciousness)
	5: 0xc77dff,  // 5D - light purple (collective)
	6: 0xf0e6ff,  // 6D - near white (return to source)
};

function getDLevel(folderPath: string): number {
	// Get D-level from folder path
	const parts = folderPath.split('/');
	for (const part of parts) {
		if (D_LEVEL_MAP[part] !== undefined) {
			return D_LEVEL_MAP[part];
		}
	}
	// Default to 2D for unknown
	return 2;
}

interface VaultNode {
	file: TFile;
	name: string;
	path: string;
	folder: string;
	links: string[];
	backlinks: string[];
	dLevel: number;  // D-theory level (0-6)
}

export default class DSpherePlugin extends Plugin {
	settings: DSphereSettings;

	async onload() {
		await this.loadSettings();

		this.registerView(
			VIEW_TYPE_DSPHERE,
			(leaf) => new DSphereView(leaf, this)
		);

		this.addCommand({
			id: 'open-d-sphere',
			name: 'Open D-Sphere View',
			callback: () => {
				this.activateView();
			}
		});

		this.addRibbonIcon('globe', 'D-Sphere', () => {
			this.activateView();
		});

		this.addSettingTab(new DSphereSettingTab(this.app, this));
	}

	async activateView() {
		const { workspace } = this.app;

		let leaf: WorkspaceLeaf | null = null;
		const leaves = workspace.getLeavesOfType(VIEW_TYPE_DSPHERE);

		if (leaves.length > 0) {
			leaf = leaves[0];
		} else {
			leaf = workspace.getRightLeaf(false);
			await leaf?.setViewState({ type: VIEW_TYPE_DSPHERE, active: true });
		}

		if (leaf) {
			workspace.revealLeaf(leaf);
		}
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

class DSphereView extends ItemView {
	plugin: DSpherePlugin;
	container: HTMLElement;
	scene: THREE.Scene;
	camera: THREE.PerspectiveCamera;
	renderer: THREE.WebGLRenderer;
	nodeGroup: THREE.Group;
	sphere: THREE.Mesh;
	nodeObjects: THREE.Mesh[] = [];
	nodeMap: Map<THREE.Mesh, VaultNode> = new Map();
	raycaster: THREE.Raycaster;
	mouse: THREE.Vector2;
	isDragging: boolean = false;
	totalDragDistance: number = 0;
	previousMouse: { x: number, y: number } = { x: 0, y: 0 };
	animationId: number | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: DSpherePlugin) {
		super(leaf);
		this.plugin = plugin;
		this.raycaster = new THREE.Raycaster();
		this.mouse = new THREE.Vector2();
	}

	getViewType() {
		return VIEW_TYPE_DSPHERE;
	}

	getDisplayText() {
		return 'D-Sphere';
	}

	getIcon() {
		return 'globe';
	}

	async onOpen() {
		this.container = this.contentEl;
		this.container.empty();
		this.container.addClass('d-sphere-container');

		// Create info overlay
		const isInside = this.plugin.settings.viewMode === 'inside';
		const info = this.container.createDiv({ cls: 'd-sphere-info' });
		info.createEl('h3', { text: isInside ? 'D-Sphere (inside)' : 'D-Sphere (outside)' });
		info.createEl('p', {
			text: isInside
				? 'Drag to look around • Scroll to widen/narrow attention • Click to open'
				: 'Drag to rotate • Scroll to zoom • Click to open'
		});

		// Create tooltip
		const tooltip = this.container.createDiv({ cls: 'd-sphere-tooltip' });
		tooltip.id = 'd-sphere-tooltip';

		// Initialize Three.js
		this.initThree();

		// Build graph from vault
		await this.buildGraph();

		// Start animation
		this.animate();

		// Add event listeners
		this.registerDomEvent(this.container, 'mousedown', this.onMouseDown.bind(this));
		this.registerDomEvent(this.container, 'mousemove', this.onMouseMove.bind(this));
		this.registerDomEvent(this.container, 'mouseup', this.onMouseUp.bind(this));
		this.registerDomEvent(this.container, 'click', this.onClick.bind(this));
		this.registerDomEvent(this.container, 'wheel', this.onWheel.bind(this));
		this.registerDomEvent(window, 'resize', this.onResize.bind(this));
	}

	initThree() {
		const width = this.container.clientWidth;
		const height = this.container.clientHeight;

		// Scene
		this.scene = new THREE.Scene();

		// Camera - position depends on view mode
		const isInside = this.plugin.settings.viewMode === 'inside';
		this.camera = new THREE.PerspectiveCamera(
			isInside ? 90 : 60,  // Wider FOV when inside to see more D's
			width / height,
			0.1,
			1000
		);

		if (isInside) {
			// Inside: observer at center, being within the d-stack
			this.camera.position.set(0, 0, 0);
		} else {
			// Outside: observer looking at d-stack as object
			this.camera.position.z = 5;
		}

		// Renderer
		this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
		this.renderer.setSize(width, height);
		this.renderer.setPixelRatio(window.devicePixelRatio);
		this.container.appendChild(this.renderer.domElement);

		// Wireframe sphere - only visible from outside
		const sphereGeo = new THREE.SphereGeometry(2, 32, 32);
		const sphereMat = new THREE.MeshBasicMaterial({
			color: 0x222233,
			wireframe: true,
			transparent: true,
			opacity: isInside ? 0.1 : 0.3,  // Subtle from inside
			side: isInside ? THREE.BackSide : THREE.FrontSide  // Render inside surface when inside
		});
		this.sphere = new THREE.Mesh(sphereGeo, sphereMat);
		this.scene.add(this.sphere);

		// Node group
		this.nodeGroup = new THREE.Group();
		this.scene.add(this.nodeGroup);
	}

	async buildGraph() {
		const files = this.app.vault.getMarkdownFiles();
		const nodes: VaultNode[] = [];

		// Build node list with links
		for (const file of files) {
			const cache = this.app.metadataCache.getFileCache(file);
			const links = cache?.links?.map(l => l.link) || [];
			const folder = file.parent?.path || '';

			nodes.push({
				file,
				name: file.basename,
				path: file.path,
				folder,
				links,
				backlinks: [],
				dLevel: getDLevel(folder)
			});
		}

		// Calculate backlinks
		for (const node of nodes) {
			for (const link of node.links) {
				const target = nodes.find(n => n.name === link || n.path === link || n.path === link + '.md');
				if (target) {
					target.backlinks.push(node.name);
				}
			}
		}

		// Get unique folders for coloring
		const folders = [...new Set(nodes.map(n => n.folder))];
		const folderColors: Record<string, number> = {};
		folders.forEach((f, i) => {
			const hue = (i / folders.length) * 360;
			folderColors[f] = new THREE.Color(`hsl(${hue}, 70%, 60%)`).getHex();
		});

		// Create 3D nodes
		const radius = 2;
		nodes.forEach((node, i) => {
			// Position using golden spiral for even distribution
			const phi = Math.acos(1 - 2 * (i + 0.5) / nodes.length);
			const theta = Math.PI * (1 + Math.sqrt(5)) * i;

			const x = radius * Math.sin(phi) * Math.cos(theta);
			const y = radius * Math.cos(phi);
			const z = radius * Math.sin(phi) * Math.sin(theta);

			// Size based on connections
			const connections = node.links.length + node.backlinks.length;
			const size = this.plugin.settings.nodeSize * (1 + connections * 0.1);

			const geo = new THREE.SphereGeometry(size, 16, 16);

			// Color based on mode
			let color: number;
			switch (this.plugin.settings.colorMode) {
				case 'd-level':
					color = D_LEVEL_COLORS[node.dLevel] || D_LEVEL_COLORS[2];
					break;
				case 'connections':
					// Color by connection count: blue (few) to red (many)
					const maxConn = Math.max(...nodes.map(n => n.links.length + n.backlinks.length));
					const ratio = connections / (maxConn || 1);
					color = new THREE.Color().setHSL(0.6 - ratio * 0.6, 0.8, 0.5).getHex();
					break;
				case 'folder':
				default:
					color = folderColors[node.folder] || 0x58a6ff;
			}

			const mat = new THREE.MeshBasicMaterial({ color });
			const mesh = new THREE.Mesh(geo, mat);
			mesh.position.set(x, y, z);

			this.nodeGroup.add(mesh);
			this.nodeObjects.push(mesh);
			this.nodeMap.set(mesh, node);
		});

		// Create connection lines
		const lineMat = new THREE.LineBasicMaterial({
			color: 0x333344,
			transparent: true,
			opacity: 0.2
		});

		for (const node of nodes) {
			const sourceMesh = this.nodeObjects.find(m => this.nodeMap.get(m)?.path === node.path);
			if (!sourceMesh) continue;

			for (const linkName of node.links) {
				const targetNode = nodes.find(n => n.name === linkName || n.path === linkName || n.path === linkName + '.md');
				if (!targetNode) continue;

				const targetMesh = this.nodeObjects.find(m => this.nodeMap.get(m)?.path === targetNode.path);
				if (!targetMesh) continue;

				const points = [sourceMesh.position.clone(), targetMesh.position.clone()];
				const geo = new THREE.BufferGeometry().setFromPoints(points);
				const line = new THREE.Line(geo, lineMat);
				this.nodeGroup.add(line);
			}
		}

		// Create trilateral faces (triangles where all 3 nodes are mutually connected)
		// Meaning lives in the face, not the nodes or edges
		if (!this.plugin.settings.showTrilaterals) {
			return; // Skip face rendering if disabled
		}

		const trilaterals: Set<string> = new Set(); // Track unique triangles

		for (const a of nodes) {
			const aMesh = this.nodeObjects.find(m => this.nodeMap.get(m)?.path === a.path);
			if (!aMesh) continue;

			for (const linkB of a.links) {
				const b = nodes.find(n => n.name === linkB || n.path === linkB || n.path === linkB + '.md');
				if (!b) continue;
				const bMesh = this.nodeObjects.find(m => this.nodeMap.get(m)?.path === b.path);
				if (!bMesh) continue;

				for (const linkC of b.links) {
					const c = nodes.find(n => n.name === linkC || n.path === linkC || n.path === linkC + '.md');
					if (!c || c.path === a.path) continue;
					const cMesh = this.nodeObjects.find(m => this.nodeMap.get(m)?.path === c.path);
					if (!cMesh) continue;

					// Check if C links back to A (closes the triangle)
					const cLinksToA = c.links.some(l =>
						a.name === l || a.path === l || a.path === l + '.md'
					) || a.links.some(l =>
						c.name === l || c.path === l || c.path === l + '.md'
					);

					if (cLinksToA) {
						// Create unique key for this triangle (sorted paths)
						const triKey = [a.path, b.path, c.path].sort().join('|');
						if (trilaterals.has(triKey)) continue;
						trilaterals.add(triKey);

						// Create triangle face
						const positions = new Float32Array([
							aMesh.position.x, aMesh.position.y, aMesh.position.z,
							bMesh.position.x, bMesh.position.y, bMesh.position.z,
							cMesh.position.x, cMesh.position.y, cMesh.position.z,
						]);

						const geometry = new THREE.BufferGeometry();
						geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

						// Color by average D-level of the three nodes
						const avgDLevel = Math.round((a.dLevel + b.dLevel + c.dLevel) / 3);
						const faceColor = D_LEVEL_COLORS[avgDLevel] || D_LEVEL_COLORS[2];

						const material = new THREE.MeshBasicMaterial({
							color: faceColor,
							transparent: true,
							opacity: 0.15,
							side: THREE.DoubleSide,
							depthWrite: false  // Prevents z-fighting
						});

						const face = new THREE.Mesh(geometry, material);
						this.nodeGroup.add(face);
					}
				}
			}
		}

		console.log(`D-Sphere: Rendered ${trilaterals.size} trilateral faces`);
	}

	animate() {
		this.animationId = requestAnimationFrame(() => this.animate());

		if (this.plugin.settings.autoRotate && !this.isDragging) {
			// Inside: world rotates around you (D's arising)
			// Outside: you watch the object rotate
			const direction = this.plugin.settings.viewMode === 'inside' ? -1 : 1;
			this.nodeGroup.rotation.y += 0.001 * direction;
			this.sphere.rotation.y += 0.001 * direction;
		}

		this.renderer.render(this.scene, this.camera);
	}

	onMouseDown(e: MouseEvent) {
		this.isDragging = true;
		this.totalDragDistance = 0;
		this.previousMouse = { x: e.clientX, y: e.clientY };
	}

	onMouseMove(e: MouseEvent) {
		const rect = this.container.getBoundingClientRect();
		this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
		this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

		if (this.isDragging) {
			const deltaX = e.clientX - this.previousMouse.x;
			const deltaY = e.clientY - this.previousMouse.y;
			this.totalDragDistance += Math.abs(deltaX) + Math.abs(deltaY);

			const isInside = this.plugin.settings.viewMode === 'inside';
			// Inside: invert rotation so dragging feels like looking around
			// Outside: rotate the sphere as object
			const direction = isInside ? -1 : 1;

			this.nodeGroup.rotation.x += deltaY * 0.005 * direction;
			this.nodeGroup.rotation.y += deltaX * 0.005 * direction;
			this.sphere.rotation.x += deltaY * 0.005 * direction;
			this.sphere.rotation.y += deltaX * 0.005 * direction;

			this.previousMouse = { x: e.clientX, y: e.clientY };
		}

		// Hover detection
		this.raycaster.setFromCamera(this.mouse, this.camera);
		const intersects = this.raycaster.intersectObjects(this.nodeObjects);

		const tooltip = document.getElementById('d-sphere-tooltip');
		if (tooltip && intersects.length > 0) {
			const node = this.nodeMap.get(intersects[0].object as THREE.Mesh);
			if (node) {
				// Show name + D-level + connection count
				const connCount = node.links.length + node.backlinks.length;
				tooltip.innerHTML = `<strong>${node.name}</strong><br/>D${node.dLevel} • ${connCount} links`;
				tooltip.style.display = 'block';
				tooltip.style.left = e.clientX + 15 + 'px';
				tooltip.style.top = e.clientY + 15 + 'px';
				this.container.style.cursor = 'pointer';
			}
		} else if (tooltip) {
			tooltip.style.display = 'none';
			this.container.style.cursor = this.isDragging ? 'grabbing' : 'grab';
		}
	}

	onMouseUp() {
		this.isDragging = false;
	}

	async onClick(e: MouseEvent) {
		if (this.totalDragDistance > 5) return;

		this.raycaster.setFromCamera(this.mouse, this.camera);
		const intersects = this.raycaster.intersectObjects(this.nodeObjects);

		if (intersects.length > 0) {
			const node = this.nodeMap.get(intersects[0].object as THREE.Mesh);
			if (node) {
				const leaf = this.app.workspace.getLeaf('tab');
				await leaf.openFile(node.file);
			}
		}
	}

	onWheel(e: WheelEvent) {
		e.preventDefault();
		const isInside = this.plugin.settings.viewMode === 'inside';

		if (isInside) {
			// Inside: adjust FOV (how much you notice at once)
			this.camera.fov += e.deltaY * 0.05;
			this.camera.fov = Math.max(30, Math.min(120, this.camera.fov));
			this.camera.updateProjectionMatrix();
		} else {
			// Outside: move camera closer/further (zoom)
			this.camera.position.z += e.deltaY * 0.005;
			this.camera.position.z = Math.max(2.5, Math.min(10, this.camera.position.z));
		}
	}

	onResize() {
		const width = this.container.clientWidth;
		const height = this.container.clientHeight;
		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();
		this.renderer.setSize(width, height);
	}

	async onClose() {
		if (this.animationId) {
			cancelAnimationFrame(this.animationId);
		}
		this.container.empty();
	}
}

class DSphereSettingTab extends PluginSettingTab {
	plugin: DSpherePlugin;

	constructor(app: App, plugin: DSpherePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl('h2', { text: 'D-Sphere Settings' });

		new Setting(containerEl)
			.setName('View mode')
			.setDesc('Inside = being within the d-stack. Outside = observing it as object.')
			.addDropdown(dropdown => dropdown
				.addOption('inside', 'Inside (being)')
				.addOption('outside', 'Outside (observing)')
				.setValue(this.plugin.settings.viewMode)
				.onChange(async (value: 'inside' | 'outside') => {
					this.plugin.settings.viewMode = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Show trilateral faces')
			.setDesc('Render triangular faces where 3 nodes are mutually connected. Meaning lives in the face.')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.showTrilaterals)
				.onChange(async (value) => {
					this.plugin.settings.showTrilaterals = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Node size')
			.setDesc('Base size of nodes in the sphere')
			.addSlider(slider => slider
				.setLimits(0.02, 0.2, 0.01)
				.setValue(this.plugin.settings.nodeSize)
				.setDynamicTooltip()
				.onChange(async (value) => {
					this.plugin.settings.nodeSize = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Auto-rotate')
			.setDesc('Slowly rotate the sphere when not interacting')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.autoRotate)
				.onChange(async (value) => {
					this.plugin.settings.autoRotate = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Show orphan notes')
			.setDesc('Include notes with no links')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.showOrphans)
				.onChange(async (value) => {
					this.plugin.settings.showOrphans = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Color mode')
			.setDesc('How to color nodes in the sphere')
			.addDropdown(dropdown => dropdown
				.addOption('d-level', 'D-Level (0D-6D purple gradient)')
				.addOption('folder', 'Folder (rainbow by directory)')
				.addOption('connections', 'Connections (blue=few, red=many)')
				.setValue(this.plugin.settings.colorMode)
				.onChange(async (value: 'folder' | 'd-level' | 'connections') => {
					this.plugin.settings.colorMode = value;
					await this.plugin.saveSettings();
				}));

		// D-Level legend
		const legendEl = containerEl.createDiv({ cls: 'd-sphere-legend' });
		legendEl.createEl('h4', { text: 'D-Level Legend' });
		const levels = [
			{ level: 0, desc: 'Source (inbox)' },
			{ level: 1, desc: 'Ground (framework, about)' },
			{ level: 2, desc: 'Infrastructure (tools, infra)' },
			{ level: 3, desc: 'Depth (research, apps)' },
			{ level: 4, desc: 'Rotation (drafts, NOW)' },
			{ level: 5, desc: 'Sessions (output)' },
			{ level: 6, desc: 'Return (synthesis)' },
		];
		for (const { level, desc } of levels) {
			const color = D_LEVEL_COLORS[level].toString(16).padStart(6, '0');
			const item = legendEl.createDiv({ cls: 'd-sphere-legend-item' });
			item.innerHTML = `<span style="display:inline-block;width:12px;height:12px;background:#${color};border-radius:50%;margin-right:8px;"></span>D${level}: ${desc}`;
		}
	}
}
