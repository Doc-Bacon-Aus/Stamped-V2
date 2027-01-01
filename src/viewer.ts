import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { DesignItem, DesignResult, ItemId } from './stamp-builder.ts';
import type { Pt } from './outline.ts';

/** How close to the middle something must be dragged to snap to it, in mm. */
const SNAP = 0.5;

type Guide = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

/** A thin line 1 mm long, to be stretched across the stamp. */
function makeGuide(): Guide {
  const guide = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.01, 1),
    new THREE.MeshBasicMaterial({
      color: 0x00b894,
      transparent: true,
      depthTest: false,
      toneMapped: false,
    }),
  );
  guide.renderOrder = 10;
  guide.visible = false;
  return guide;
}

export class StampViewer {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private baseMesh: THREE.Mesh | null = null;
  private baseMaterial: THREE.MeshStandardMaterial;
  private svgMaterial: THREE.MeshStandardMaterial;
  private canvas: HTMLCanvasElement;
  private grid: THREE.GridHelper;

  private ghostMaterial = new THREE.LineBasicMaterial({ color: 0xff7a00, depthTest: false, toneMapped: false });
  /** Colours match the key in the sidebar. */
  private warningMaterials = {
    tooThin: new THREE.MeshBasicMaterial({ color: 0xe02020, toneMapped: false }),
    fragile: new THREE.MeshBasicMaterial({ color: 0xffc400, toneMapped: false }),
    closedGaps: new THREE.MeshBasicMaterial({ color: 0x9b30d9, toneMapped: false }),
  };
  /** Preview-only marker for the alignment notch; never exported. */
  private notchMarker = new THREE.Group();

  private design: THREE.Mesh | null = null;
  private handle: THREE.Mesh | null = null;
  private items: DesignItem[] = [];
  /** Outline that follows the pointer while something is dragged. */
  private ghost: THREE.LineSegments | null = null;
  private dragged: DesignItem | null = null;
  /** Lines through the middle of the stamp, shown while dragging. */
  private guides = { vertical: makeGuide(), horizontal: makeGuide() };

  /** Something has changed since the last frame was drawn. */
  private stale = true;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private dragStart = new THREE.Vector3();

  /** Called when a drag ends, with the distance moved across the face (y up). */
  onMove: ((id: ItemId, dx: number, dy: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a1a1a);

    const rect = canvas.parentElement!.getBoundingClientRect();
    this.camera = new THREE.PerspectiveCamera(45, rect.width / rect.height, 0.1, 1000);
    this.camera.position.set(0, 30, 50);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setSize(rect.width, rect.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0, 0);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.5);
    dirLight.position.set(10, 20, 10);
    this.scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0xffffff, 0.5);
    fillLight.position.set(-10, 10, -10);
    this.scene.add(fillLight);

    const ambient = new THREE.AmbientLight(0xffffff, 0.4);
    this.scene.add(ambient);

    this.grid = new THREE.GridHelper(160, 80, 0x333333, 0x222222);
    this.scene.add(this.grid);

    this.baseMaterial = new THREE.MeshStandardMaterial({
      color: 0xb0b0b0,
      roughness: 0.6,
      metalness: 0.1,
    });

    this.svgMaterial = new THREE.MeshStandardMaterial({
      color: 0x4a9eff,
      roughness: 0.4,
      metalness: 0.1,
    });

    this.guides.horizontal.rotation.y = Math.PI / 2;
    this.scene.add(this.guides.vertical, this.guides.horizontal);

    this.buildNotchMarker();
    this.scene.add(this.notchMarker);

    const resizeObserver = new ResizeObserver(() => this.handleResize());
    resizeObserver.observe(canvas.parentElement!);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);

    canvas.addEventListener('webglcontextrestored', this.redraw);

    this.animate();
  }

  private redraw = (): void => {
    this.stale = true;
  };

  setBase(geometry: THREE.BufferGeometry): void {
    this.redraw();
    if (this.baseMesh) {
      this.scene.remove(this.baseMesh);
      this.baseMesh.geometry.dispose();
    }
    this.baseMesh = new THREE.Mesh(geometry, this.baseMaterial);
    this.scene.add(this.baseMesh);
  }

  /** Show a handle standing `offset` mm to the right, or none. Its geometry is
   * shared with the exporter (Z up), so it is turned here, not changed. */
  setHandle(geometry: THREE.BufferGeometry | null, offset = 0): void {
    this.redraw();
    if (this.handle) this.scene.remove(this.handle);
    this.handle = null;
    if (!geometry) return;
    this.handle = new THREE.Mesh(geometry, this.baseMaterial);
    this.handle.rotation.x = -Math.PI / 2;
    this.handle.position.set(offset, -6, 0); // level with the underside of the stamp
    this.scene.add(this.handle);
  }

  private buildNotchMarker(): void {
    const material = new THREE.MeshBasicMaterial({
      color: 0xff7a00,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    // Fills the real notch in the rim on the back of the stamp.
    const fill = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.9, 3.3), material);
    fill.name = 'fill';
    fill.position.set(0, -5.5, -16.85);

    // Arrow beside the face, its tip on the stamp's top edge.
    const arrow = new THREE.Group();
    arrow.name = 'arrow';
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, -0.3, -1.5, 0, -3.3, 1.5, 0, -3.3], 3),
    );
    arrow.add(new THREE.Mesh(triangle, material));

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.font = '700 72px "Segoe UI", Roboto, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ff7a00';
    ctx.fillText('TOP', 128, 50);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true, toneMapped: false }),
    );
    label.scale.set(6.4, 2.4, 1);
    label.position.set(0, 0, -5);
    arrow.add(label);

    this.notchMarker.add(fill, arrow);
  }

  /** Put the arrow against the top edge of a stamp `height` mm tall. */
  placeNotchMarker(height: number, faceY: number, scale: number): void {
    this.redraw();
    const arrow = this.notchMarker.getObjectByName('arrow')!;
    // Never closer than the socket collar, which is 37 mm across.
    arrow.position.set(0, faceY, -Math.max(height / 2, 18.5));
    arrow.scale.setScalar(scale);
  }

  setNotchMarkerVisible(visible: boolean): void {
    this.notchMarker.visible = visible;
    this.redraw();
  }

  setDesign(result: DesignResult, showWarnings: boolean): void {
    this.removeDesign();
    this.design = new THREE.Mesh(result.geometry, this.svgMaterial);
    if (showWarnings) {
      for (const key of ['closedGaps', 'fragile', 'tooThin'] as const) {
        const overlay = result.warnings[key];
        if (overlay) this.design.add(new THREE.Mesh(overlay, this.warningMaterials[key]));
      }
    }
    this.items = result.items;
    this.dragPlane.set(new THREE.Vector3(0, 1, 0), -result.top);
    this.scene.add(this.design);
  }

  removeDesign(): void {
    this.redraw();
    this.endDrag();
    this.items = [];
    if (!this.design) return;
    this.scene.remove(this.design);
    this.design.geometry.dispose();
    for (const child of this.design.children) (child as THREE.Mesh).geometry.dispose();
    this.design = null;
  }

  /** Move the camera in or out in proportion to a change in stamp size. */
  zoomBy(factor: number): void {
    this.camera.position.sub(this.controls.target).multiplyScalar(factor).add(this.controls.target);
  }

  private updatePointer(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  /** Where the pointer meets the stamping surface, or null if it misses. */
  private pointOnFace(e: PointerEvent): THREE.Vector3 | null {
    this.updatePointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.ray.intersectPlane(this.dragPlane, new THREE.Vector3());
  }

  /** The item under a point; text wins over the image behind it. */
  private itemAt(p: THREE.Vector3): DesignItem | null {
    return this.items.find((item) => insideConvex(item.hull, p.x, -p.z, 0.6)) ?? null;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const p = this.pointOnFace(e);
    const item = p && this.itemAt(p);
    if (!p || !item) return;
    this.dragged = item;
    this.dragStart.copy(p);
    this.controls.enabled = false;
    this.canvas.setPointerCapture(e.pointerId);
    this.canvas.style.cursor = 'grabbing';

    const y = -this.dragPlane.constant + 0.2;
    const points: number[] = [];
    for (const contour of item.outline) {
      contour.forEach(([ax, ay], i) => {
        const [bx, by] = contour[(i + 1) % contour.length];
        points.push(ax, y, -ay, bx, y, -by);
      });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    this.ghost = new THREE.LineSegments(geometry, this.ghostMaterial);
    this.ghost.renderOrder = 11; // drawn last, so the stamp can't cover it
    this.scene.add(this.ghost);

    const size = new THREE.Box3().setFromObject(this.baseMesh!).getSize(new THREE.Vector3());
    for (const guide of Object.values(this.guides)) {
      guide.visible = true;
      guide.position.y = y;
    }
    this.guides.vertical.scale.z = size.z;
    this.guides.horizontal.scale.z = size.x;
    this.moveGhost(0, 0);
    e.preventDefault();
  };

  private onPointerMove = (e: PointerEvent): void => {
    const p = this.pointOnFace(e);
    if (this.dragged) {
      if (p) this.moveGhost(p.x - this.dragStart.x, p.z - this.dragStart.z);
    } else {
      this.canvas.style.cursor = p && this.itemAt(p) ? 'grab' : '';
    }
  };

  /** Move the outline, snapping it to the middle of the stamp when it is close.
   * The guide lines up brightly in each direction that is centred. */
  private moveGhost(dx: number, dz: number): void {
    if (!this.ghost || !this.dragged) return;
    this.redraw();
    const xs = this.dragged.hull.map(([x]) => x);
    const zs = this.dragged.hull.map(([, y]) => -y);
    const middle = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
    const snap = (centre: number, move: number, guide: Guide) => {
      const centred = Math.abs(centre + move) < SNAP;
      guide.material.opacity = centred ? 1 : 0.25;
      guide.scale.x = centred ? 1.6 : 1;
      return centred ? -centre : move;
    };
    this.ghost.position.set(
      snap(middle(xs), dx, this.guides.vertical),
      0,
      snap(middle(zs), dz, this.guides.horizontal),
    );
  }

  private onPointerUp = (): void => {
    if (!this.dragged || !this.ghost) return;
    const { id } = this.dragged;
    const { x, z } = this.ghost.position;
    this.endDrag();
    if (Math.hypot(x, z) > 0.05) this.onMove?.(id, x, -z);
  };

  private endDrag(): void {
    this.redraw();
    for (const guide of Object.values(this.guides)) guide.visible = false;
    if (this.ghost) {
      this.scene.remove(this.ghost);
      this.ghost.geometry.dispose();
      this.ghost = null;
    }
    if (!this.dragged) return;
    this.dragged = null;
    this.controls.enabled = true;
    this.canvas.style.cursor = '';
  }

  setSceneBackground(bgColor: number, gridColor: number, gridSubColor: number): void {
    this.scene.background = new THREE.Color(bgColor);
    this.scene.remove(this.grid);
    this.grid.dispose();
    this.grid = new THREE.GridHelper(160, 80, gridColor, gridSubColor);
    this.scene.add(this.grid);
    this.redraw();
  }

  private handleResize(): void {
    const parent = this.renderer.domElement.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    this.camera.aspect = rect.width / rect.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(rect.width, rect.height);
    this.renderer.render(this.scene, this.camera); // at once, as resizing clears the canvas
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    // Still frames are not redrawn, which saves battery and keeps fans quiet.
    if (!this.controls.update() && !this.stale) return;
    this.stale = false;
    this.renderer.render(this.scene, this.camera);
  };
}

/** Whether a point is inside a counter-clockwise convex polygon, or within
 * `margin` of it. */
function insideConvex(polygon: Pt[], x: number, y: number, margin: number): boolean {
  return polygon.every(([ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % polygon.length];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    return ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / len >= -margin;
  });
}
