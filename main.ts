import { App, Plugin, PluginSettingTab, Setting, WorkspaceLeaf, ItemView, TFile, TFolder } from 'obsidian';
import * as THREE from 'three';

const VIEW_TYPE_DSPHERE = 'd-sphere-view';

interface DSphereSettings {
	nodeSize: number;
	autoRotate: boolean;
	showOrphans: boolean;
	colorByFolder: boolean;
}

const DEFAULT_SETTINGS: DSphereSettings = {
	nodeSize: 0.08,
	autoRotate: true,
	showOrphans: true,
	colorByFolder: true
};

interface VaultNode {
	file: TFile;
	name: string;
	path: string;
	folder: string;
	links: string[];
	backlinks: string[];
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
		const info = this.container.createDiv({ cls: 'd-sphere-info' });
		info.createEl('h3', { text: 'D-Sphere' });
		info.createEl('p', { text: 'Drag to rotate • Scroll to zoom • Click to open' });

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

		// Camera
		this.camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000);
		this.camera.position.z = 5;

		// Renderer
		this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
		this.renderer.setSize(width, height);
		this.renderer.setPixelRatio(window.devicePixelRatio);
		this.container.appendChild(this.renderer.domElement);

		// Wireframe sphere
		const sphereGeo = new THREE.SphereGeometry(2, 32, 32);
		const sphereMat = new THREE.MeshBasicMaterial({
			color: 0x222233,
			wireframe: true,
			transparent: true,
			opacity: 0.3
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
				backlinks: []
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
			const color = this.plugin.settings.colorByFolder
				? folderColors[node.folder] || 0x58a6ff
				: 0x58a6ff;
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
	}

	animate() {
		this.animationId = requestAnimationFrame(() => this.animate());

		if (this.plugin.settings.autoRotate && !this.isDragging) {
			this.nodeGroup.rotation.y += 0.001;
			this.sphere.rotation.y += 0.001;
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

			this.nodeGroup.rotation.x += deltaY * 0.005;
			this.nodeGroup.rotation.y += deltaX * 0.005;
			this.sphere.rotation.x += deltaY * 0.005;
			this.sphere.rotation.y += deltaX * 0.005;

			this.previousMouse = { x: e.clientX, y: e.clientY };
		}

		// Hover detection
		this.raycaster.setFromCamera(this.mouse, this.camera);
		const intersects = this.raycaster.intersectObjects(this.nodeObjects);

		const tooltip = document.getElementById('d-sphere-tooltip');
		if (tooltip && intersects.length > 0) {
			const node = this.nodeMap.get(intersects[0].object as THREE.Mesh);
			if (node) {
				tooltip.textContent = node.name;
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
		this.camera.position.z += e.deltaY * 0.005;
		this.camera.position.z = Math.max(2.5, Math.min(10, this.camera.position.z));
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
			.setName('Color by folder')
			.setDesc('Color nodes based on their folder')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.colorByFolder)
				.onChange(async (value) => {
					this.plugin.settings.colorByFolder = value;
					await this.plugin.saveSettings();
				}));
	}
}
