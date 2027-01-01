import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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

  /** Preview-only marker for the alignment notch; never exported. */
  private notchMarker = new THREE.Group();

  svgMesh: THREE.Mesh | null = null;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private isDragging = false;
  private dragOffset = new THREE.Vector3();

  /** Called when a drag ends, with the distance moved across the face. */
  onMove: ((dx: number, dz: number) => void) | null = null;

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

    this.buildNotchMarker();
    this.scene.add(this.notchMarker);

    const resizeObserver = new ResizeObserver(() => this.handleResize());
    resizeObserver.observe(canvas.parentElement!);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);

    this.animate();
  }

  setBase(geometry: THREE.BufferGeometry): void {
    if (this.baseMesh) {
      this.scene.remove(this.baseMesh);
      this.baseMesh.geometry.dispose();
    }
    this.baseMesh = new THREE.Mesh(geometry, this.baseMaterial);
    this.scene.add(this.baseMesh);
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
    const arrow = this.notchMarker.getObjectByName('arrow')!;
    // Never closer than the socket collar, which is 37 mm across.
    arrow.position.set(0, faceY, -Math.max(height / 2, 18.5));
    arrow.scale.setScalar(scale);
  }

  setNotchMarkerVisible(visible: boolean): void {
    this.notchMarker.visible = visible;
  }

  /** Show a relief whose geometry is already in its final position. */
  setSVG(geometry: THREE.BufferGeometry, faceY: number): void {
    this.removeSVG();
    this.svgMesh = new THREE.Mesh(geometry, this.svgMaterial);
    this.dragPlane.set(new THREE.Vector3(0, 1, 0), -faceY);
    this.scene.add(this.svgMesh);
  }

  removeSVG(): void {
    if (this.svgMesh) {
      this.scene.remove(this.svgMesh);
      this.svgMesh.geometry.dispose();
      this.svgMesh = null;
    }
    this.endDrag();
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

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !this.svgMesh) return;

    this.updatePointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const intersects = this.raycaster.intersectObject(this.svgMesh);
    if (intersects.length > 0) {
      this.isDragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      this.controls.enabled = false;
      this.canvas.style.cursor = 'grabbing';

      const hitPoint = new THREE.Vector3();
      this.raycaster.ray.intersectPlane(this.dragPlane, hitPoint);
      this.dragOffset.copy(this.svgMesh.position).sub(hitPoint);

      e.preventDefault();
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.svgMesh) return;

    this.updatePointer(e);

    if (this.isDragging) {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hitPoint = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.dragPlane, hitPoint)) {
        this.svgMesh.position.x = hitPoint.x + this.dragOffset.x;
        this.svgMesh.position.z = hitPoint.z + this.dragOffset.z;
      }
    } else {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const intersects = this.raycaster.intersectObject(this.svgMesh);
      this.canvas.style.cursor = intersects.length > 0 ? 'grab' : '';
    }
  };

  private onPointerUp = (): void => {
    if (!this.isDragging) return;
    const moved = this.svgMesh?.position;
    this.endDrag();
    if (moved && (moved.x !== 0 || moved.z !== 0)) this.onMove?.(moved.x, moved.z);
  };

  private endDrag(): void {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.controls.enabled = true;
    this.canvas.style.cursor = '';
  }

  setSceneBackground(bgColor: number, gridColor: number, gridSubColor: number): void {
    this.scene.background = new THREE.Color(bgColor);
    this.scene.remove(this.grid);
    this.grid = new THREE.GridHelper(160, 80, gridColor, gridSubColor);
    this.scene.add(this.grid);
  }

  private handleResize(): void {
    const parent = this.renderer.domElement.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    this.camera.aspect = rect.width / rect.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(rect.width, rect.height);
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };
}
